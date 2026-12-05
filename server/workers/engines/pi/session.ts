import type {
  AgentSession,
  ToolDefinition,
  AgentToolResult,
} from '@earendil-works/pi-coding-agent';
import {
  ModelTurnError,
  type EngineOptions,
  type EngineSession,
} from '../../plugin-runtime/engines.js';
import type { RustToolBridge, WorkerToolRegistry } from '../../plugin-runtime/services.js';
import { KILO_FREE_PROFILE } from '../../../../shared/free-model.js';
import { createWorkerModel } from './model.js';
import { toWorkerEvent } from './events.js';
import {
  presentTutoringReply,
  tutoringFormat,
  tutoringScope,
  tutoringTurn,
  type TutoringTurn,
} from './tutoring.js';

const MODEL_RETRY_TIMEOUT_MS = 20_000;

function modelTimedOut(details = ''): boolean {
  return /^(Request timed out\.|(?:408|504)(?=[:\s]|$))/.test(details);
}

/** All Pi SDK objects stay behind this engine boundary. Rust remains the tool authority. */
export class PiEngineSession implements EngineSession {
  private readonly cancellation = new AbortController();
  private readonly signal: AbortSignal;
  private session?: AgentSession;
  private unsubscribe?: () => void;
  private initializing?: Promise<void>;
  private aborting?: Promise<void>;
  private stopping?: Promise<void>;
  private retryDeadline?: AbortSignal;
  constructor(
    private readonly options: EngineOptions,
    private readonly bridge: RustToolBridge,
    private readonly tools: WorkerToolRegistry,
  ) {
    this.signal = AbortSignal.any([options.signal, this.cancellation.signal]);
  }
  start(): Promise<void> {
    return (this.initializing ??= this.initialize());
  }
  private async initialize(): Promise<void> {
    this.signal.throwIfAborted();
    const pi = await import('@earendil-works/pi-coding-agent');
    this.signal.throwIfAborted();
    const run = this.options.run;
    const { runtime, model } = await createWorkerModel(pi, run, this.signal);
    this.signal.throwIfAborted();
    const loader = new pi.DefaultResourceLoader({
      cwd: run.cwd,
      agentDir: run.cwd,
      noExtensions: true,
      noSkills: true,
      noPromptTemplates: true,
      noThemes: true,
      noContextFiles: true,
      systemPromptOverride: () => run.systemPrompt,
    });
    await loader.reload();
    this.signal.throwIfAborted();
    const available = new Set(this.tools.names());
    const definitions = this.bridge.definitions().filter((tool) => available.has(tool.name));
    const customTools: ToolDefinition[] = definitions.map((tool) => ({
      ...tool,
      label: tool.name,
      parameters: tool.parameters as ToolDefinition['parameters'],
      execute: async (callId, args, signal) =>
        (await this.tools.invoke(tool.name, callId, args, signal)) as AgentToolResult<unknown>,
    }));
    const settingsManager = pi.SettingsManager.inMemory({
      retry: {
        enabled: false,
        maxRetries: 1,
        baseDelayMs: 500,
        ...(run.profile.provider === KILO_FREE_PROFILE.provider && {
          provider: { timeoutMs: MODEL_RETRY_TIMEOUT_MS },
        }),
      },
      compaction: { enabled: false },
    });
    const { session } = await pi.createAgentSession({
      cwd: run.cwd,
      agentDir: run.cwd,
      model,
      modelRuntime: runtime,
      thinkingLevel: 'off',
      tools: definitions.map((tool) => tool.name),
      resourceLoader: loader,
      customTools,
      sessionManager: pi.SessionManager.inMemory(run.cwd),
      settingsManager,
    });
    this.session = session;
    this.signal.throwIfAborted();
    let canRetryTimeout = true;
    let retryPending = false;
    const scope = tutoringScope(run.prompt);
    let teaching: TutoringTurn | undefined;
    const visibleReplies = new Map<string, string>();
    const stream = session.agent.streamFunction;
    session.agent.streamFunction = (model, context, options) => {
      if (scope) {
        const lastUser = context.messages.findLast((message) => message.role === 'user');
        const input = lastUser?.content;
        const text =
          typeof input === 'string'
            ? input
            : input?.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('');
        teaching = tutoringTurn(scope, text ?? '');
        if (visibleReplies.size) {
          // A queued follow-up should see the reply the family received, never the discarded draft.
          context = {
            ...context,
            messages: context.messages.map((message) => {
              if (message.role !== 'assistant') return message;
              const raw = message.content
                .flatMap((part) => (part.type === 'text' ? [part.text] : []))
                .join('');
              const visible = visibleReplies.get(raw);
              return visible === undefined
                ? message
                : { ...message, content: [{ type: 'text', text: visible }] };
            }),
          };
        }
        if (teaching) {
          context = {
            ...context,
            messages: [
              ...context.messages.slice(0, context.messages[0]?.role === 'system' ? 1 : 0),
              { role: 'system', content: tutoringFormat(teaching), timestamp: 0 },
              ...context.messages.slice(context.messages[0]?.role === 'system' ? 1 : 0),
            ],
          };
        }
      }
      if (!retryPending) return stream(model, context, options);
      retryPending = false;
      const deadline = AbortSignal.timeout(MODEL_RETRY_TIMEOUT_MS);
      this.retryDeadline = deadline;
      const signals = [this.signal, deadline];
      if (options?.signal) signals.push(options.signal);
      return stream(model, context, { ...options, signal: AbortSignal.any(signals) });
    };
    this.unsubscribe = session.subscribe((event) => {
      if (this.signal.aborted || this.stopping) return;
      if (event.type === 'auto_retry_start') {
        canRetryTimeout = false;
        retryPending = true;
      }
      if (event.type === 'tool_execution_start') canRetryTimeout = false;
      if (
        (event.type === 'message_update' || event.type === 'message_end') &&
        event.message.role === 'assistant'
      ) {
        if (event.message.content.length) canRetryTimeout = false;
        // Let Pi retry the model request once before the assistant emits any output or starts a tool.
        const retry =
          event.type === 'message_end' &&
          canRetryTimeout &&
          event.message.stopReason === 'error' &&
          modelTimedOut(event.message.errorMessage);
        if (retry !== settingsManager.getRetryEnabled()) settingsManager.setRetryEnabled(retry);
      }
      const adapted = toWorkerEvent(event);
      if (!adapted) return;
      if (
        teaching &&
        adapted.type !== 'tool_execution_end' &&
        adapted.message.role === 'assistant'
      ) {
        const raw = adapted.message.content.map((part) => part.text).join('');
        if (
          event.type === 'message_end' &&
          event.message.role === 'assistant' &&
          event.message.stopReason === 'stop'
        ) {
          const visible = presentTutoringReply(raw, teaching);
          visibleReplies.set(raw, visible);
          adapted.message.content = [{ type: 'text', text: visible }];
        } else {
          adapted.message.content = [];
        }
      }
      this.options.onEvent(adapted);
    });
  }
  private ready(): AgentSession {
    this.signal.throwIfAborted();
    if (!this.session || this.stopping) throw Error('Engine session is unavailable.');
    return this.session;
  }
  async prompt(text: string): Promise<void> {
    const session = this.ready();
    await session.prompt(text, { expandPromptTemplates: false });
    this.signal.throwIfAborted();
    const last = session.messages.filter((message) => message.role === 'assistant').at(-1);
    if (last?.stopReason === 'aborted' && this.retryDeadline?.aborted)
      throw new ModelTurnError('MODEL_TIMEOUT');
    if (last?.stopReason === 'length') throw new ModelTurnError('MODEL_OUTPUT_LIMIT');
    if (last?.stopReason === 'error') {
      const details = last.errorMessage ?? '';
      if (/^429(?=[:\s]|$)/.test(details)) throw new ModelTurnError('MODEL_RATE_LIMITED');
      if (modelTimedOut(details)) throw new ModelTurnError('MODEL_TIMEOUT');
    }
    if (last?.stopReason !== 'stop') throw Error('Model did not finish its reply.');
  }
  async steer(text: string): Promise<void> {
    await this.ready().steer(text);
  }
  async followUp(text: string): Promise<void> {
    await this.ready().followUp(text);
  }
  abort(): Promise<void> {
    this.cancellation.abort();
    return (this.aborting ??= (async () => {
      // Initialization may acquire a session after cancellation. Await and release it too.
      await this.initializing?.catch(() => {});
      await this.session?.abort();
    })());
  }
  dispose(): Promise<void> {
    return (this.stopping ??= (async () => {
      try {
        await this.abort();
      } finally {
        try {
          this.unsubscribe?.();
        } finally {
          await this.session?.dispose();
        }
      }
    })());
  }
}

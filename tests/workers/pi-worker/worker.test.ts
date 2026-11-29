import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, stream } from '../../fixtures/workers/pi-worker/worker.fixture.js';
import { parseCommand } from '../../../server/workers/pi-worker/protocol.js';

test('the real Pi child delegates an explicit tool to its host and completes only after the tool result', async () => {
  const f = await fixture((_body, res, count) =>
    count === 1
      ? stream(res, undefined, { name: 'save_note', arguments: { text: 'Synthetic note' } })
      : stream(res, 'Saved by the host.'),
  );
  try {
    f.input.tools = [
      {
        name: 'save_note',
        description: 'Ask the host to save a note.',
        parameters: {
          type: 'object',
          properties: { text: { type: 'string' } },
          required: ['text'],
        },
      },
    ];
    f.send(f.input);
    await f.until(
      () => f.events.some((event) => event.type === 'tool_call'),
      'tool request reached host',
    );
    const call = f.events.find((event) => event.type === 'tool_call');
    assert.equal(call.runId, f.input.runId);
    assert.equal(call.name, 'save_note');
    assert.deepEqual(call.arguments, { text: 'Synthetic note' });
    assert.equal(
      f.events.some((event) => event.type === 'settled'),
      false,
    );
    assert.deepEqual(
      f.requests[0].tools.map((tool: any) => tool.function.name),
      ['save_note'],
    );
    f.send({
      type: 'tool_result',
      runId: 'a-stale-run',
      callId: call.callId,
      result: { content: [{ type: 'text', text: 'Wrong result' }] },
    });
    await f.until(
      () => f.events.some((event) => event.type === 'protocol_error'),
      'stale tool result rejected',
    );
    assert.equal(f.requests.length, 1);
    f.send({
      type: 'tool_result',
      runId: f.input.runId,
      callId: call.callId,
      result: {
        content: [{ type: 'text', text: 'Host saved the note.' }],
        details: { saved: true },
      },
    });
    await f.until(() => f.events.some((event) => event.type === 'settled'), 'real Pi run settled');
    assert.equal(f.events.find((event) => event.type === 'settled').status, 'completed');
    assert.equal(f.requests.length, 2);
    assert.ok(JSON.stringify(f.requests[1]).includes('Host saved the note.'));
    assert.equal(JSON.stringify(f.events).includes(f.input.profile.apiKey!), false);
  } finally {
    await f.close();
  }
});

test('a token-limited reply reports the output limit and its partial text', async () => {
  const partial = 'Only the first paragraph.';
  const f = await fixture((_body, res) => stream(res, partial, undefined, 'length'));
  try {
    f.send(f.input);
    await f.until(
      () => f.events.some((e) => e.type === 'started'),
      'Pi worker initialized',
      30_000,
    );
    await f.until(() => f.events.some((e) => e.type === 'settled'), 'truncated reply settled');
    const end = f.events.find(
      (e) => e.event?.type === 'message_end' && e.event.message.role === 'assistant',
    );
    assert.deepEqual(end.event.message.content, [{ type: 'text', text: partial }]);
    assert.equal(f.requests.length, 1);
    const settled = f.events.find((e) => e.type === 'settled');
    assert.equal(settled.status, 'error');
    assert.equal(settled.code, 'MODEL_OUTPUT_LIMIT');
  } finally {
    await f.close();
  }
});

test('a timeout before output retries the same model without redelivering the group message', async () => {
  const f = await fixture((_body, res, count) => {
    if (count === 1) {
      res.writeHead(504, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'Synthetic gateway timeout' } }));
    } else stream(res, 'Received in the group.');
  });
  try {
    f.send(f.input);
    await f.until(() => f.events.some((event) => event.type === 'settled'), 'retry settled');
    assert.equal(f.events.find((event) => event.type === 'settled').status, 'completed');
    assert.equal(f.requests.length, 2);
    assert.equal(f.requests[0].model, f.input.profile.model);
    assert.equal(f.requests[1].model, f.input.profile.model);
    assert.deepEqual(f.requests[0].messages, f.requests[1].messages);
    assert.equal(
      f.events.filter(
        (event) => event.event?.type === 'message_start' && event.event.message.role === 'user',
      ).length,
      1,
    );
    assert.ok(
      f.events.some(
        (event) =>
          event.event?.type === 'message_end' &&
          event.event.message.content?.[0]?.text === 'Received in the group.',
      ),
    );
  } finally {
    await f.close();
  }
});

test('a timeout after partial output preserves the response without replaying it', async () => {
  const partial = 'Already visible.';
  const f = await fixture((_body, res) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.write(
      `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: partial } }] })}\n\n`,
    );
    res.end('data: {"error":{"message":"504 gateway timeout"}}\n\n');
  });
  try {
    f.send(f.input);
    await f.until(
      () => f.events.some((event) => event.type === 'settled'),
      'partial reply settled',
    );
    assert.equal(f.events.find((event) => event.type === 'settled').status, 'error');
    assert.equal(f.events.find((event) => event.type === 'settled').code, 'MODEL_TIMEOUT');
    assert.equal(f.requests.length, 1);
    assert.ok(
      f.events.some(
        (event) =>
          event.event?.type === 'message_end' && event.event.message.content?.[0]?.text === partial,
      ),
    );
  } finally {
    await f.close();
  }
});

test('a timeout after tool execution does not redispatch the task', async () => {
  const f = await fixture((_body, res, count) => {
    if (count === 1) stream(res, undefined, { name: 'save_note', arguments: {} });
    else {
      res.writeHead(504, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'Synthetic gateway timeout' } }));
    }
  });
  try {
    f.input.tools = [
      { name: 'save_note', description: 'Save a note', parameters: { type: 'object' } },
    ];
    f.send(f.input);
    await f.until(() => f.events.some((event) => event.type === 'tool_call'), 'tool call ready');
    f.send({
      type: 'tool_result',
      runId: f.input.runId,
      callId: f.events.find((event) => event.type === 'tool_call').callId,
      result: { content: [{ type: 'text', text: 'Saved.' }], details: {} },
    });
    await f.until(() => f.events.some((event) => event.type === 'settled'), 'tool run settled');
    assert.equal(f.events.find((event) => event.type === 'settled').code, 'MODEL_TIMEOUT');
    assert.equal(f.events.filter((event) => event.type === 'tool_call').length, 1);
    assert.equal(f.requests.length, 2);
  } finally {
    await f.close();
  }
});

for (const [status, code] of [
  [429, 'MODEL_RATE_LIMITED'],
  [504, 'MODEL_TIMEOUT'],
] as const) {
  test(`provider HTTP ${status} returns ${code} without leaking upstream details`, async () => {
    const f = await fixture((_body, res) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Retry-After': '0' });
      res.end(JSON.stringify({ error: { message: 'Synthetic private upstream body' } }));
    });
    try {
      f.send(f.input);
      await f.until(
        () => f.events.some((event) => event.type === 'settled'),
        'provider failure settled',
      );
      const settled = f.events.find((event) => event.type === 'settled');
      assert.equal(settled.status, 'error');
      assert.equal(settled.code, code);
      assert.equal(f.requests.length, status === 504 ? 2 : 1);
      assert.doesNotMatch(JSON.stringify(f.events), /Synthetic private upstream body/);
    } finally {
      await f.close();
    }
  });
}

test('aborting the process-owned run produces cancellation without completing or dispatching another model call', async () => {
  const f = await fixture((_body, res) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  });
  try {
    f.send(f.input);
    await f.until(() => f.requests.length === 1, 'model request started');
    f.send({ type: 'abort', runId: f.input.runId });
    await f.until(
      () => f.events.some((event) => event.type === 'settled'),
      'cancelled run settled',
    );
    assert.equal(f.events.find((event) => event.type === 'settled').status, 'cancelled');
    assert.equal(f.requests.length, 1);
  } finally {
    await f.close();
  }
});

test('the protocol bounds frame size and accepts no unknown tool definitions or unbound commands', () => {
  assert.throws(() => parseCommand(JSON.stringify({ type: 'abort', runId: '../escape' })));
  assert.throws(() => parseCommand(' '.repeat(2 * 1024 * 1024 + 1)));
  assert.throws(() =>
    parseCommand(
      JSON.stringify({
        type: 'start',
        version: 1,
        runId: 'run',
        cwd: '/tmp',
        systemPrompt: '',
        prompt: 'task',
        profile: { provider: 'test', model: 'test' },
        tools: [{ name: 'tool', description: 'test', parameters: { type: 'array' } }],
      }),
    ),
  );
});

test('steering and follow-up delivery receipts are emitted only when Pi consumes each bound input', async () => {
  let finishFirst: (() => void) | undefined;
  const f = await fixture((_body, res, count) => {
    if (count === 1) finishFirst = () => stream(res, 'Initial synthetic reply.');
    else stream(res, 'Reply to the queued synthetic input.');
  });
  try {
    f.send(f.input);
    await f.until(() => !!finishFirst, 'initial model request started');
    f.send({
      type: 'steer',
      runId: f.input.runId,
      inputId: 'steer-receipt',
      text: 'Synthetic steering requirement.',
    });
    f.send({
      type: 'follow_up',
      runId: f.input.runId,
      inputId: 'follow-receipt',
      text: 'Synthetic follow-up requirement.',
    });
    await new Promise((done) => setTimeout(done, 50));
    assert.equal(
      f.events.some((event) => event.type === 'input_delivered'),
      false,
    );
    finishFirst!();
    await f.until(
      () => f.events.some((event) => event.type === 'settled'),
      'queued inputs completed',
    );
    assert.equal(f.events.find((event) => event.type === 'settled').status, 'completed');
    assert.deepEqual(
      f.events.filter((event) => event.type === 'input_delivered').map((event) => event.inputId),
      ['steer-receipt', 'follow-receipt'],
    );
    assert.equal(f.requests.length, 3);
    assert.ok(JSON.stringify(f.requests[1].messages).includes('Synthetic steering requirement.'));
    assert.ok(JSON.stringify(f.requests[2].messages).includes('Synthetic follow-up requirement.'));
  } finally {
    await f.close();
  }
});

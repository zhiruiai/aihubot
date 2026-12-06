import { Loader2 } from 'lucide-react';
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { isSharedBot } from '../../../shared/shared-bots';
import { AppBrandMark } from '../components/AppBrandMark';
import { LoadBoundary } from '../components/LoadBoundary';
import FirstUseWelcome, { type FirstUsePurpose } from '../components/modelSettings/FirstUseWelcome';
import { Dialog } from '../components/UI';
import { uiText } from '../i18n';
import { primaryConversation } from '../primaryBot';
import { isConversationHidden } from '../sidebarRoster';
import type { WorkspaceModel } from './types';
import './FirstWorkspaceSetup.css';

const FirstModelSetup = lazy(() => import('../components/modelSettings/FirstModelSetup'));

const drafts = {
  write: 'settings:firstUseDraftWrite',
  organize: 'settings:firstUseDraftOrganize',
  collaborate: 'settings:firstUseDraftCollaborate',
  develop: 'settings:firstUseDraftDevelop',
  learn: 'settings:firstUseDraftLearn',
  explore: 'settings:firstUseDraftExplore',
} as const;

function firstConversation(data: WorkspaceModel['data']) {
  const primary = primaryConversation(data, data.primaryBot);
  if (primary && !isConversationHidden(primary, data.sidebarRoster)) return primary;
  if (data.primaryBot?.agentId || data.conversations.length !== 1) return;
  const [chat] = data.conversations;
  if (
    !chat.isGroup &&
    !chat.isHumanDirect &&
    chat.agentIds.length === 1 &&
    !isConversationHidden(chat, data.sidebarRoster) &&
    data.agents.some((bot) => bot.id === chat.agentIds[0] && !isSharedBot(bot))
  )
    return chat;
}

type Step = 'model' | 'purpose' | 'done';
type SetupState = { scope: string; step: Step; purpose?: FirstUsePurpose; enteredChat?: string };

export function useFirstWorkspaceSetup(model: WorkspaceModel, enabled: boolean) {
  const { data, navigationScope: scope, currentUserId: userId } = model;
  const workspace = model.account?.workspace;
  const desktop = document.documentElement.dataset.openbotDesktop === 'true';
  const [state, setState] = useState<SetupState>();
  const active = state?.scope === scope ? state : undefined;
  const cookie = userId && `aihubot-model-setup-${encodeURIComponent(userId)}`;
  const eligible = enabled && desktop && !!workspace && !!userId && model.canManage;
  const saved = useMemo(
    () =>
      eligible && cookie
        ? document.cookie
            .split(';')
            .map((entry) => entry.trimStart())
            .find((entry) => entry.startsWith(`${cookie}=`))
            ?.slice(cookie.length + 1)
        : undefined,
    [scope, eligible, cookie],
  );
  const step =
    active?.step ??
    (saved === 'purpose' ? 'purpose' : !saved && !data.settings.configured ? 'model' : 'done');
  const personal = workspace?.kind === 'personal';
  const restore = !active && saved === 'completed' && !model.mobileHome && !model.selected;
  const target =
    eligible && personal && (step !== 'done' || restore) ? firstConversation(data) : undefined;
  const blank =
    step !== 'done' && target && !data.messages.some((message) => message.role !== 'system');

  // On the embedded runtime the origin port can change between launches. Keep the
  // model and welcome steps together in the existing workspace-scoped host cookie.
  function remember(value: 'later' | 'purpose' | 'completed') {
    if (cookie && workspace)
      document.cookie = `${cookie}=${value}; Path=/w/${encodeURIComponent(workspace.id)}; SameSite=Strict; Max-Age=31536000`;
  }

  useEffect(() => {
    if (restore && target && !model.selectedRef.current) {
      model.openConversation(target);
    }
  }, [restore, target]);

  if (
    !eligible ||
    !workspace ||
    !userId ||
    model.modal ||
    step === 'done' ||
    (!blank && step === 'purpose')
  ) {
    return { enteredChat: active?.enteredChat };
  }

  function advance() {
    if (!blank) {
      remember('later');
      setState({ scope, step: 'done' });
      return;
    }
    remember('purpose');
    setState({ ...active, scope, step: 'purpose' });
  }

  function finish(purpose?: FirstUsePurpose) {
    if (!target) return;
    remember('completed');
    model.openConversation(target);
    model.setShowDetail(false);
    if (purpose) {
      const text = uiText(drafts[purpose]);
      model.updateComposer(target.id, (previous) =>
        previous.text ? previous : { ...previous, text },
      );
    }
    setState({ scope, step: 'done', enteredChat: target.id });
    if (!model.mobileHome)
      requestAnimationFrame(() => {
        if (model.selectedRef.current === target.id) model.composerRef.current?.focus();
      });
  }

  if (step === 'purpose')
    return {
      screen: (
        <main className="first-use-screen">
          <FirstUseWelcome
            key={scope}
            purpose={active?.purpose}
            onPurposeChange={(purpose) => setState({ scope, step: 'purpose', purpose })}
            onContinue={() => active?.purpose && finish(active.purpose)}
            onSkip={() => finish()}
            onBack={() => setState({ ...active, scope, step: 'model' })}
          />
        </main>
      ),
    };

  const modelSetup = (
    <LoadBoundary resetKey={scope} onClose={advance}>
      <Suspense
        fallback={
          <Dialog title={uiText('common:loading')} onClose={advance}>
            <Loader2 className="spin" size={18} aria-hidden="true" />
          </Dialog>
        }
      >
        <FirstModelSetup
          key={scope}
          userId={userId}
          workspaceId={workspace.id}
          team={!personal}
          settings={data.settings}
          onClose={advance}
          onSettingsChanged={(settings) => {
            model.setData((previous) => previous && { ...previous, settings });
            if (settings.configured && blank) advance();
            void model.refresh();
            if (settings.configured && !blank) model.setToast(uiText('settings:firstModelSaved'));
          }}
        />
      </Suspense>
    </LoadBoundary>
  );
  return blank
    ? {
        screen: (
          <main className="first-use-screen first-use-model-screen">
            <div className="first-use-wordmark">
              <AppBrandMark size={30} />
              <span>Ai-HuBot</span>
            </div>
            {modelSetup}
          </main>
        ),
      }
    : { modelSetup };
}

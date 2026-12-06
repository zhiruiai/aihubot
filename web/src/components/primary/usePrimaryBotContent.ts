import { uiText } from '../../i18n';
import { useEffect, useRef, useState } from 'react';
import type { PrimaryBotState, UpdatePrimaryBot } from '../../../../shared/primary-bot';
import { isSharedBot } from '../../../../shared/shared-bots';
import { DEFAULT_TIME_ZONE, normalizeTimeZone } from '../../../../shared/time-zone';
import type { Bootstrap } from '../../../../shared/types';
import { ApiError } from '../../api';
import { useAvatarEdits } from '../../avatarImages';
import { newBotProfileDraft, botProfileProblem, withDefaultBotRole } from '../../botProfiles';
import { confirmedPrimary, createPrimaryBotScope } from '../../primaryBot';
import { PrimaryBotMode, Props } from './parts';
export function usePrimaryBotContent(props: Props & { avatarBodyColor?: string }) {
  const { avatarBodyColor } = props;
  const avatarEdits = useAvatarEdits();
  const latest = useRef(props);
  latest.current = props;
  const [scope] = useState(() =>
    createPrimaryBotScope({ ...props, identity: () => latest.current }),
  );
  const [base, setBase] = useState<PrimaryBotState>(),
    [observed, setObserved] = useState<PrimaryBotState>();
  const [mode, setMode] = useState<PrimaryBotMode>(
    props.initialMode || (props.state?.agentId ? 'select' : 'create'),
  );
  const [agentId, setAgentId] = useState(props.state?.agentId || ''),
    [draft, setDraft] = useState(() => newBotProfileDraft(avatarBodyColor));
  function checkInDraft(value?: PrimaryBotState) {
    return {
      ...(value?.checkIn || { enabled: true, time: '09:00' }),
      timeZone:
        value?.checkIn.timeZone ??
        (value?.agentId ? DEFAULT_TIME_ZONE : latest.current.defaultTimeZone || DEFAULT_TIME_ZONE),
    };
  }
  const [checkIn, setCheckIn] = useState(() => checkInDraft(props.state));
  const [loading, setLoading] = useState(true),
    [saving, setSaving] = useState(false),
    [review, setReview] = useState(false);
  const [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [confirmClear, setConfirmClear] = useState(false),
    [leave, setLeave] = useState<(() => void) | null>(null);
  const editorFocus = useRef<HTMLElement | undefined>(undefined);
  const writing = useRef(false),
    running = useRef(false),
    baseline = useRef('');
  const currentForm = JSON.stringify({ agentId, draft, checkIn });
  if (!baseline.current) baseline.current = currentForm;
  const locked = loading || saving;
  const available = !props.team && !!base?.available;
  function accept(value: PrimaryBotState, initial = false) {
    avatarEdits.reset();
    const nextMode =
      initial && props.initialMode ? props.initialMode : value.agentId ? 'select' : 'create';
    const nextDraft = newBotProfileDraft(avatarBodyColor);
    setBase(value);
    setAgentId(value.agentId || '');
    const nextCheckIn = checkInDraft(value);
    setCheckIn(nextCheckIn);
    setDraft(nextDraft);
    setMode(nextMode);
    baseline.current = JSON.stringify({
      agentId: value.agentId || '',
      draft: nextDraft,
      checkIn: nextCheckIn,
    });
    setReview(false);
    setObserved(undefined);
    setError('');
    setNotice('');
    setConfirmClear(false);
  }
  useEffect(() => {
    scope.resume();
    const ticket = scope.ticket();
    void scope
      .request<PrimaryBotState>('/primary-bot')
      .then((value) => {
        if (scope.current(ticket)) accept(value, true);
      })
      .catch((cause) => {
        if (scope.current(ticket)) setError((cause as Error).message);
      })
      .finally(() => {
        if (scope.current(ticket)) setLoading(false);
      });
    return () => scope.suspend();
  }, [scope]);
  function hasChanges() {
    const avatar = avatarEdits.current();
    return currentForm !== baseline.current || avatar.pending || avatar.changed;
  }
  function askToLeave(work: () => void) {
    if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement)
      editorFocus.current = document.activeElement;
    setLeave(() => work);
  }
  useEffect(() => {
    if (leave || !editorFocus.current) return;
    editorFocus.current.focus();
    editorFocus.current = undefined;
  }, [leave]);
  function navigate(work: () => void) {
    if (!scope.current(scope.ticket()) || running.current || avatarEdits.current().busy) return;
    if (hasChanges()) askToLeave(work);
    else work();
  }
  function close() {
    if (!scope.current(scope.ticket())) {
      latest.current.onClose();
      return;
    }
    if (writing.current) return;
    if (leave) setLeave(null);
    else if (confirmClear) setConfirmClear(false);
    else if (hasChanges()) askToLeave(latest.current.onClose);
    else latest.current.onClose();
  }
  async function readCurrent() {
    if (!scope.current(scope.ticket()) || running.current) return;
    const ticket = scope.ticket();
    running.current = true;
    setSaving(true);
    setError('');
    try {
      const value = await scope.request<PrimaryBotState>('/primary-bot');
      if (!scope.current(ticket)) return;
      if (!base) accept(value, true);
      else {
        setObserved(value);
        setReview(true);
      }
    } catch (cause) {
      if (scope.current(ticket)) setError((cause as Error).message);
    } finally {
      running.current = false;
      if (scope.current(ticket)) setSaving(false);
    }
  }
  async function openCurrent(value: PrimaryBotState) {
    if (!scope.current(scope.ticket()) || running.current) return;
    const ticket = scope.ticket();
    running.current = true;
    setSaving(true);
    setError('');
    try {
      const snapshot = await scope.request<Bootstrap>('/bootstrap');
      if (scope.current(ticket)) latest.current.onSaved(value, confirmedPrimary(snapshot, value));
    } catch (cause) {
      if (scope.current(ticket)) setError((cause as Error).message);
    } finally {
      running.current = false;
      if (scope.current(ticket)) setSaving(false);
    }
  }
  async function save(clear = false) {
    const ticket = scope.ticket();
    if (
      !scope.current(ticket) ||
      running.current ||
      locked ||
      review ||
      !base?.available ||
      latest.current.team
    )
      return;
    if (avatarEdits.current().pending) {
      setError(uiText('bots:text_865a354e722e'));
      return;
    }
    const profile = withDefaultBotRole(draft);
    const problem = clear
      ? ''
      : !/^([01]\d|2[0-3]):[0-5]\d$/.test(checkIn.time)
        ? uiText('bots:text_509cae761656')
        : mode === 'create'
          ? botProfileProblem(profile)
          : !latest.current.agents.some((agent) => agent.id === agentId && !isSharedBot(agent))
            ? uiText('bots:text_40451dd72adc')
            : '';
    if (problem) {
      setError(problem);
      return;
    }
    let selectedCheckIn = checkIn;
    if (!clear) {
      try {
        selectedCheckIn = { ...checkIn, timeZone: normalizeTimeZone(checkIn.timeZone) };
      } catch (cause) {
        setError((cause as Error).message);
        return;
      }
    }
    const body: UpdatePrimaryBot = clear
      ? { mode: 'clear', expectedRevision: base.revision }
      : mode === 'create'
        ? { mode, bot: profile, checkIn: selectedCheckIn, expectedRevision: base.revision }
        : { mode, agentId, checkIn: selectedCheckIn, expectedRevision: base.revision };
    running.current = true;
    writing.current = true;
    setSaving(true);
    setError('');
    setNotice('');
    let written = false;
    try {
      const value = await scope.request<PrimaryBotState>('/primary-bot', 'PUT', body);
      if (!scope.current(ticket)) return;
      written = true;
      setObserved(value);
      setReview(true);
      if (clear) {
        latest.current.onSaved(value);
        return;
      }
      const snapshot = await scope.request<Bootstrap>('/bootstrap');
      if (scope.current(ticket)) latest.current.onSaved(value, confirmedPrimary(snapshot, value));
    } catch (cause) {
      if (!scope.current(ticket)) return;
      setError((cause as Error).message);
      if (written) {
        setReview(true);
        setNotice(uiText('bots:text_2b78f4d9d6da'));
      } else if (
        !(cause instanceof ApiError) ||
        cause.status === 0 ||
        cause.status === 408 ||
        cause.status >= 500 ||
        cause.status === 409
      ) {
        setReview(true);
        setNotice(
          cause instanceof ApiError && cause.status === 409
            ? uiText('bots:text_d96574587d89')
            : uiText('bots:text_47b51ec4484e'),
        );
      }
    } finally {
      writing.current = false;
      running.current = false;
      if (scope.current(ticket)) setSaving(false);
    }
  }

  return {
    navigate,
    close,
    props,
    loading,
    base,
    available,
    mode,
    locked,
    review,
    avatarEdits,
    setMode,
    save,
    agentId,
    setAgentId,
    draft,
    setDraft,
    checkIn,
    setCheckIn,
    scope,
    running,
    saving,
    confirmClear,
    setConfirmClear,
    error,
    notice,
    readCurrent,
    observed,
    openCurrent,
    accept,
    leave,
    setLeave,
  };
}

import { Bell, ChevronRight, Plus } from 'lucide-react';
import { useRef, useState } from 'react';
import {
  groupApiPath,
  type GroupAccess,
  type GroupFollowUp,
  type SharedGroup,
} from '../../groupCollaboration';
import { uiText } from '../../i18n';
import { platformApi, platformTime } from '../platformApi';
import './SharedGroupFollowUp.css';

const localTomorrow = () => {
  const date = new Date(Date.now() + 86_400_000);
  return new Date(date.valueOf() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

export function SharedGroupFollowUp({
  group,
  snapshot,
  userId,
  onLocate,
}: {
  group: GroupAccess;
  snapshot: SharedGroup;
  userId: string;
  onLocate: (id: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<GroupFollowUp>();
  const pending = useRef<{ digest: string; id: string }>(undefined);
  const path = groupApiPath(group) + '/follow-up';
  const latest = snapshot.followUp;
  const followUp =
    result &&
    (!latest ||
      (result.id !== latest.id && result.createdAt > latest.createdAt) ||
      (result.id === latest.id &&
        latest.status === 'waiting' &&
        (result.status !== 'waiting' || !latest.remindedAt)))
      ? result
      : latest;
  const waiting = followUp?.status === 'waiting';
  const person = (id: string) =>
    snapshot.members.find((member) => member.userId === id)?.name ||
    uiText('collaboration:followUpUnavailablePerson');
  const sources = snapshot.messages
    .filter(
      (message) =>
        message.status !== 'running' &&
        !message.metadata?.groupFollowUpReminder &&
        (message.kind === 'text' || message.kind === 'file' || message.kind === 'website_project'),
    )
    .slice(-30)
    .reverse();
  const canCreate = snapshot.canManage && snapshot.members.length > 1 && snapshot.agents.length > 0;
  if (!followUp && !canCreate) return null;

  async function submit(form: HTMLFormElement) {
    const input = new FormData(form);
    const due = new Date(String(input.get('dueAt')));
    if (!Number.isFinite(due.valueOf()) || due.valueOf() <= Date.now()) {
      setError(uiText('collaboration:followUpDateInvalid'));
      return;
    }
    const data = {
      title: String(input.get('title')).trim(),
      botId: String(input.get('botId')),
      assigneeId: String(input.get('assigneeId')),
      sourceMessageId: String(input.get('sourceMessageId')),
      dueAt: due.toISOString(),
    };
    const digest = JSON.stringify(data);
    const id = pending.current?.digest === digest ? pending.current.id : crypto.randomUUID();
    pending.current = { id, digest };
    await change(path, 'POST', { ...data, id });
  }

  async function change(endpoint: string, method: 'POST' | 'PATCH', data: object) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      setResult(await platformApi<GroupFollowUp>(endpoint, method, data, { expectedUser: userId }));
      setEditing(false);
      pending.current = undefined;
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const decide = (status: 'confirmed' | 'cancelled') => {
    if (followUp) void change(path + '/' + encodeURIComponent(followUp.id), 'PATCH', { status });
  };

  return (
    <section
      className="detail-section shared-group-follow-up"
      aria-label={uiText('collaboration:followUpTitle')}
    >
      <div className="section-label">
        <Bell size={14} aria-hidden="true" />
        <span>{uiText('collaboration:followUpTitle')}</span>
      </div>
      {followUp && (
        <div className="shared-follow-up-summary">
          <div className="shared-follow-up-title">
            <strong>{followUp.title}</strong>
            <span>
              {uiText(
                followUp.status === 'confirmed'
                  ? 'collaboration:followUpConfirmed'
                  : followUp.status === 'cancelled'
                    ? 'collaboration:followUpCancelled'
                    : followUp.remindedAt
                      ? 'collaboration:followUpReminded'
                      : 'collaboration:followUpWaiting',
              )}
            </span>
          </div>
          <dl>
            <dt>{uiText('collaboration:followUpAssignee')}</dt>
            <dd>{person(followUp.assigneeId)}</dd>
            <dt>{uiText('collaboration:followUpOrganizer')}</dt>
            <dd>{person(followUp.createdBy)}</dd>
            <dt>Bot</dt>
            <dd>
              {snapshot.agents.find((agent) => agent.id === followUp.botId)?.name ||
                uiText('collaboration:followUpUnavailablePerson')}
            </dd>
            <dt>{uiText('collaboration:followUpDue')}</dt>
            <dd>{platformTime(followUp.dueAt)}</dd>
          </dl>
          {snapshot.messages.some(({ id }) => id === followUp.sourceMessageId) && (
            <button
              type="button"
              className="text-button"
              onClick={() => onLocate(followUp.sourceMessageId)}
            >
              {uiText('collaboration:followUpSource')}
              <ChevronRight size={13} aria-hidden="true" />
            </button>
          )}
          {waiting && (
            <div className="shared-follow-up-actions">
              {followUp.assigneeId === userId && (
                <button
                  type="button"
                  className="primary-button"
                  onClick={() => decide('confirmed')}
                  disabled={busy}
                >
                  {uiText('collaboration:followUpConfirm')}
                </button>
              )}
              {snapshot.canManage && followUp.createdBy === userId && (
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => decide('cancelled')}
                  disabled={busy}
                >
                  {uiText('collaboration:followUpCancel')}
                </button>
              )}
            </div>
          )}
        </div>
      )}
      {canCreate &&
        !waiting &&
        (editing ? (
          <form
            className="dialog-form shared-follow-up-form"
            onSubmit={(event) => {
              event.preventDefault();
              void submit(event.currentTarget);
            }}
          >
            <label>
              {uiText('collaboration:followUpSubject')}
              <input name="title" required maxLength={120} />
            </label>
            <label>
              {uiText('collaboration:followUpSource')}
              <select name="sourceMessageId" required>
                {sources.map((message) => (
                  <option key={message.id} value={message.id}>
                    {message.content.replace(/\s+/g, ' ').trim().slice(0, 72)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {uiText('collaboration:followUpAssignee')}
              <select
                name="assigneeId"
                required
                defaultValue={snapshot.members.find((member) => member.userId !== userId)?.userId}
              >
                {snapshot.members.map((member) => (
                  <option value={member.userId} key={member.userId}>
                    {member.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Bot
              <select name="botId" required>
                {snapshot.agents.map((agent) => (
                  <option value={agent.id} key={agent.id}>
                    {agent.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {uiText('collaboration:followUpDue')}
              <input type="datetime-local" name="dueAt" defaultValue={localTomorrow()} required />
            </label>
            <p className="field-help">{uiText('collaboration:followUpHelp')}</p>
            <div className="shared-follow-up-actions">
              <button type="submit" className="primary-button" disabled={busy || !sources.length}>
                {uiText('collaboration:followUpSave')}
              </button>
              <button
                type="button"
                className="secondary-button"
                disabled={busy}
                onClick={() => {
                  setEditing(false);
                  setError('');
                }}
              >
                {uiText('common:close')}
              </button>
            </div>
          </form>
        ) : (
          <button
            className="add-detail-row"
            type="button"
            onClick={() => setEditing(true)}
            disabled={!sources.length}
          >
            <Plus size={15} aria-hidden="true" />
            {uiText('collaboration:followUpAdd')}
          </button>
        ))}
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

import {
  ArrowLeft,
  Bookmark,
  BookmarkCheck,
  Check,
  Copy,
  Link2,
  Loader2,
  MessageCircle,
  UserMinus,
  UserPlus,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { BotAgent } from '../../../shared/types';
import {
  groupApiPath,
  groupInvitePath,
  groupPath,
  type GroupAccess,
  type GroupInvite,
  type GroupPeople,
} from '../groupCollaboration';
import { uiText } from '../i18n';
import { useOpenConversationRoute } from '../platform/conversationRoutes';
import { platformApi, platformTime } from '../platform/platformApi';
import { PersonInitial } from './PersonInitial';
import { Avatar } from './Avatar';
import { GroupContactOptions } from './GroupContactOptions';
import { useContacts } from '../useContacts';
import { Dialog, IconButton } from './UI';
import './GroupCollaboration.css';
import './GroupPeopleDialog.css';

type Props = {
  group: GroupAccess;
  userId: string;
  people?: GroupPeople;
  agents: readonly BotAgent[];
  loading?: boolean;
  error?: string;
  reload: () => void;
  onClose: () => void;
  allowDirect?: boolean;
};

export function GroupPeopleDialog(props: Props) {
  const { group, userId } = props;
  return <GroupPeoplePanel key={groupApiPath(group) + '/' + userId} {...props} />;
}

function GroupPeoplePanel({
  group,
  userId,
  people,
  agents,
  loading,
  error,
  reload,
  onClose,
  allowDirect = true,
}: Props) {
  const contacts = useContacts(userId);
  const openConversation = useOpenConversationRoute();
  const [inviting, setInviting] = useState(false);
  const [recipient, setRecipient] = useState('');
  const [invite, setInvite] = useState<GroupInvite>();
  const [pending, setPending] = useState(false);
  const [copied, setCopied] = useState(false);
  const [issue, setIssue] = useState('');
  const [opening, setOpening] = useState<string>();
  const [removing, setRemoving] = useState<string>();
  const [removed, setRemoved] = useState<string[]>([]);
  const request = useRef<AbortController | null>(null);
  const linkInput = useRef<HTMLInputElement>(null);
  const createButton = useRef<HTMLButtonElement>(null);
  const inviteButton = useRef<HTMLButtonElement>(null);
  useEffect(() => () => request.current?.abort(), []);
  const canManage = people?.canManage === true;
  const members = people?.members.filter(({ userId: id }) => !removed.includes(id)) || [];
  const memberIds = new Set(members.map((person) => person.userId));
  const savedIds = new Set(contacts.directory?.contacts.map((person) => person.userId));
  const invitees =
    contacts.directory?.contacts.filter((person) => !memberIds.has(person.userId)) || [];
  const invalidRecipient = !!recipient && !invitees.some((person) => person.userId === recipient);
  const url = invite && new URL(groupInvitePath(invite.token), window.location.origin).href;

  function changeView(next: boolean) {
    setInviting(next);
    setIssue('');
    requestAnimationFrame(() => (next ? createButton : inviteButton).current?.focus());
  }

  async function createInvite() {
    if (!canManage || request.current || invalidRecipient) return;
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setCopied(false);
    setIssue('');
    try {
      const result = await platformApi<GroupInvite>(
        groupApiPath(group) + '/people/invitations',
        'POST',
        recipient ? { recipientUserId: recipient } : {},
        { expectedUser: userId, signal: controller.signal },
      );
      if (!controller.signal.aborted) {
        setInvite(result);
        reload();
      }
    } catch (cause) {
      if (!controller.signal.aborted) setIssue((cause as Error).message);
    } finally {
      if (request.current === controller) request.current = null;
      if (!controller.signal.aborted) setPending(false);
    }
  }

  async function openDirect(personId: string) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setOpening(personId);
    setIssue('');
    try {
      const chat = await platformApi<GroupAccess>(
        groupApiPath(group) + '/people/' + encodeURIComponent(personId) + '/direct',
        'POST',
        undefined,
        { expectedUser: userId, signal: controller.signal },
      );
      if (!controller.signal.aborted) {
        onClose();
        openConversation(groupPath(chat));
      }
    } catch (cause) {
      if (!controller.signal.aborted) setIssue((cause as Error).message);
    } finally {
      if (request.current === controller) request.current = null;
      if (!controller.signal.aborted) setOpening(undefined);
    }
  }

  async function removePerson(personId: string) {
    if (request.current || !canManage) return;
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setIssue('');
    try {
      await platformApi(
        groupApiPath(group) + '/people/' + encodeURIComponent(personId),
        'DELETE',
        undefined,
        { expectedUser: userId, signal: controller.signal },
      );
      if (!controller.signal.aborted) {
        setRemoving(undefined);
        setRemoved((previous) => [...previous, personId]);
        reload();
      }
    } catch (cause) {
      if (!controller.signal.aborted) setIssue((cause as Error).message);
    } finally {
      if (request.current === controller) request.current = null;
      if (!controller.signal.aborted) setPending(false);
    }
  }

  async function copyInvite() {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setIssue('');
    } catch {
      setCopied(false);
      setIssue(uiText('collaboration:copyManually'));
      linkInput.current?.focus();
    }
  }

  const inviteView = inviting && canManage;
  const disabled = pending || !!opening;

  return (
    <Dialog
      title={uiText(inviteView ? 'collaboration:invite' : 'collaboration:members')}
      subtitle={
        !inviteView && people
          ? uiText('collaboration:membersCount', { people: members.length, bots: agents.length })
          : undefined
      }
      className="group-people-dialog group-roster-dialog"
      onClose={onClose}
      headerActions={
        inviteView ? (
          <IconButton
            label={uiText('workspace:groupRosterBack')}
            onClick={() => changeView(false)}
            disabled={disabled}
          >
            <ArrowLeft size={17} />
          </IconButton>
        ) : undefined
      }
    >
      {inviteView ? (
        <div className="group-roster-invitation">
          <p className="field-help">{uiText('collaboration:inviteHelp')}</p>
          {(invitees.length > 0 || invalidRecipient) && (
            <label className="group-invite-recipient">
              {uiText('workspace:contactsInviteOnly')}
              <select
                disabled={disabled}
                value={recipient}
                onChange={(event) => {
                  setRecipient(event.target.value);
                  setInvite(undefined);
                  setCopied(false);
                  setIssue('');
                }}
              >
                <option value="">{uiText('workspace:contactsAnyoneWithLink')}</option>
                {invalidRecipient && (
                  <option value={recipient} disabled>
                    {uiText('workspace:contactsInviteUnavailable')}
                  </option>
                )}
                {invitees.map((person) => (
                  <option key={person.userId} value={person.userId}>
                    {person.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button
            ref={createButton}
            className="primary-button group-create-invite"
            type="button"
            disabled={disabled || invalidRecipient}
            onClick={() => void createInvite()}
          >
            {pending ? <Loader2 size={15} className="spin" /> : <Link2 size={15} />}
            {uiText('collaboration:createLink')}
          </button>
          {url && invite && (
            <div className="group-invite-result">
              <div className="group-invite-copy">
                <input
                  ref={linkInput}
                  readOnly
                  value={url}
                  aria-label={uiText('collaboration:inviteTitle')}
                  onFocus={(event) => event.currentTarget.select()}
                />
                <button
                  className="secondary-button"
                  type="button"
                  disabled={disabled}
                  onClick={() => void copyInvite()}
                >
                  {copied ? <Check size={15} /> : <Copy size={15} />}
                  {uiText(copied ? 'collaboration:copied' : 'collaboration:copyLink')}
                </button>
              </div>
              <small className="field-help">
                {uiText('collaboration:inviteExpires', { date: platformTime(invite.expiresAt) })}
              </small>
            </div>
          )}
        </div>
      ) : (
        <>
          {loading && !people && (
            <p className="field-help" role="status">
              {uiText('common:loading')}
            </p>
          )}
          {error && (
            <div className="group-people-error">
              <p className="error-text" role="alert">
                {error}
              </p>
              <button className="secondary-button" type="button" onClick={reload}>
                {uiText('collaboration:retry')}
              </button>
            </div>
          )}
          {people && (
            <section className="group-roster-section">
              <div className="group-roster-heading">
                <h3>{uiText('workspace:groupRosterPeople')}</h3>
                {canManage && (
                  <button
                    ref={inviteButton}
                    className="secondary-button"
                    type="button"
                    disabled={disabled}
                    onClick={() => changeView(true)}
                  >
                    <UserPlus size={15} aria-hidden="true" />
                    {uiText('collaboration:invite')}
                  </button>
                )}
              </div>
              <ul className="group-people-list">
                {members.map((person) => {
                  const self = person.userId === userId;
                  const host = person.role === 'owner' || person.role === 'host';
                  const saved = savedIds.has(person.userId);
                  return (
                    <li key={person.userId}>
                      <PersonInitial name={person.name} />
                      <div className="group-roster-member">
                        <strong title={person.name}>{person.name}</strong>
                        {(self || host) && (
                          <small>
                            {[
                              host && uiText('collaboration:host'),
                              self && uiText('workspace:groupRosterSelf'),
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </small>
                        )}
                      </div>
                      <div className="group-member-actions">
                        {allowDirect && !self && (
                          <button
                            type="button"
                            className="group-roster-direct"
                            disabled={disabled}
                            aria-label={uiText('collaboration:direct', { name: person.name })}
                            title={uiText('collaboration:direct', { name: person.name })}
                            onClick={() => void openDirect(person.userId)}
                          >
                            {opening === person.userId ? (
                              <Loader2 size={15} className="spin" />
                            ) : (
                              <MessageCircle size={15} />
                            )}
                            {uiText('workspace:groupRosterMessage')}
                          </button>
                        )}
                        {contacts.directory?.enabled &&
                          !self &&
                          (saved ? (
                            <span
                              className="group-roster-saved"
                              role="img"
                              title={uiText('workspace:contactsSaved')}
                              aria-label={uiText('workspace:contactsSaved')}
                            >
                              <BookmarkCheck size={16} aria-hidden="true" />
                            </span>
                          ) : (
                            <IconButton
                              label={uiText('workspace:contactsSavePerson', { name: person.name })}
                              disabled={contacts.saving}
                              onClick={() => void contacts.save(group, person.userId)}
                            >
                              <Bookmark size={16} />
                            </IconButton>
                          ))}
                        {canManage && !self && !host && (
                          <IconButton
                            label={uiText('collaboration:removeMember', { name: person.name })}
                            disabled={disabled}
                            onClick={() => {
                              setRemoving(person.userId);
                              setIssue('');
                            }}
                          >
                            <UserMinus size={15} />
                          </IconButton>
                        )}
                      </div>
                      {removing === person.userId && (
                        <div className="group-member-removal">
                          <p className="field-help">{uiText('collaboration:removeConfirm')}</p>
                          <button
                            className="secondary-button"
                            type="button"
                            disabled={pending}
                            onClick={() => setRemoving(undefined)}
                          >
                            {uiText('collaboration:cancelAction')}
                          </button>
                          <button
                            className="secondary-button"
                            type="button"
                            disabled={pending}
                            onClick={() => void removePerson(person.userId)}
                          >
                            {uiText('collaboration:removeAction')}
                          </button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
          {agents.length > 0 && (
            <section className="group-roster-section">
              <div className="group-roster-heading">
                <h3>{uiText('workspace:groupRosterBots')}</h3>
              </div>
              <ul className="group-people-list">
                {agents.map((agent) => (
                  <li key={agent.id}>
                    <Avatar agent={agent} size={32} />
                    <div className="group-roster-member">
                      <strong title={agent.name}>{agent.name}</strong>
                      {agent.role && <small title={agent.role}>{agent.role}</small>}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {people && <GroupContactOptions {...contacts} />}
        </>
      )}
      {issue && (
        <p className="error-text" role="alert">
          {issue}
        </p>
      )}
    </Dialog>
  );
}

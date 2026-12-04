import { Check, ChevronLeft, Loader2, Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  groupApiPath,
  type GroupAccess,
  type GroupPerson,
  type SharedGroup,
} from '../groupCollaboration';
import { uiText } from '../i18n';
import { platformApi } from '../platform/platformApi';
import { Avatar } from './Avatar';

interface PersonalBot {
  id: string;
  name: string;
  role: string;
  added: boolean;
}

export function GroupBotRoster({
  group,
  userId,
  agents,
  members,
  canBring,
  reload,
}: {
  group: GroupAccess;
  userId: string;
  agents: Readonly<SharedGroup['agents']>;
  members: readonly GroupPerson[];
  canBring: boolean;
  reload: () => void;
}) {
  const [choosing, setChoosing] = useState(false);
  if (!agents.length && !canBring) return null;
  const open = choosing && canBring;
  return (
    <section className="group-roster-section">
      <div className="group-roster-heading">
        <h3>{uiText(open ? 'collaboration:myBots' : 'workspace:groupRosterBots')}</h3>
        {canBring && (
          <button
            type="button"
            className="secondary-button"
            aria-expanded={open}
            onClick={() => setChoosing(!open)}
          >
            {open ? <ChevronLeft size={15} aria-hidden /> : <Plus size={15} aria-hidden />}
            {uiText(open ? 'workspace:groupRosterBack' : 'collaboration:bringMyBot')}
          </button>
        )}
      </div>
      {open ? (
        <PersonalBotPicker
          path={groupApiPath(group) + '/member-bots'}
          userId={userId}
          reload={reload}
        />
      ) : (
        <ul className="group-people-list">
          {agents.map((agent) => {
            const owner =
              agent.ownership?.name ??
              members.find((person) => person.userId === agent.ownerUserId)?.name;
            const byline =
              owner &&
              uiText(
                agent.ownership?.source === 'workspace'
                  ? 'collaboration:botWorkspaceOwner'
                  : 'collaboration:ownedBotByline',
                { name: owner },
              );
            const detail = [byline, agent.role].filter(Boolean).join(' · ');
            return (
              <li key={agent.id}>
                <Avatar agent={agent} size={32} />
                <div className="group-roster-member">
                  <strong title={agent.name}>{agent.name}</strong>
                  {detail && <small title={detail}>{detail}</small>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function PersonalBotPicker({
  path,
  userId,
  reload,
}: {
  path: string;
  userId: string;
  reload: () => void;
}) {
  const [bots, setBots] = useState<PersonalBot[]>();
  const [issue, setIssue] = useState('');
  const [revision, setRevision] = useState(0);
  const [adding, setAdding] = useState('');
  const operation = useRef<AbortController | null>(null);
  useEffect(() => {
    const request = new AbortController();
    setIssue('');
    platformApi<{ items: PersonalBot[] }>(path, 'GET', undefined, {
      expectedUser: userId,
      signal: request.signal,
    })
      .then(({ items }) => {
        if (!request.signal.aborted) setBots(items);
      })
      .catch((cause: Error) => {
        if (!request.signal.aborted) setIssue(cause.message);
      });
    return () => {
      request.abort();
      operation.current?.abort();
    };
  }, [path, userId, revision]);

  async function add(bot: PersonalBot) {
    if (bot.added || operation.current) return;
    const request = new AbortController();
    operation.current = request;
    setIssue('');
    setAdding(bot.id);
    try {
      await platformApi(
        path,
        'POST',
        { agentId: bot.id },
        {
          expectedUser: userId,
          signal: request.signal,
        },
      );
      if (!request.signal.aborted) {
        setBots((items) =>
          items?.map((item) => (item.id === bot.id ? { ...item, added: true } : item)),
        );
        reload();
      }
    } catch (cause) {
      if (!request.signal.aborted) setIssue((cause as Error).message);
    } finally {
      operation.current = null;
      if (!request.signal.aborted) setAdding('');
    }
  }

  return (
    <>
      {issue && (
        <div className="group-people-error">
          <p role="alert" className="error-text">
            {issue}
          </p>
          {!bots && (
            <button
              type="button"
              className="secondary-button"
              onClick={() => setRevision(revision + 1)}
            >
              {uiText('collaboration:retry')}
            </button>
          )}
        </div>
      )}
      {!bots && !issue && (
        <p role="status" className="field-help">
          {uiText('common:loading')}
        </p>
      )}
      {bots?.length === 0 && <p className="field-help">{uiText('collaboration:noPersonalBots')}</p>}
      {bots && (
        <ul className="group-people-list">
          {bots.map((bot) => (
            <li key={bot.id}>
              <Avatar agent={bot} size={32} />
              <div className="group-roster-member">
                <strong title={bot.name}>{bot.name}</strong>
                {bot.role && <small title={bot.role}>{bot.role}</small>}
              </div>
              {bot.added ? (
                <small className="group-bot-added" role="status">
                  <Check size={14} aria-hidden />
                  {uiText('collaboration:botInGroup')}
                </small>
              ) : (
                <button
                  type="button"
                  className="group-roster-direct"
                  disabled={!!adding}
                  aria-label={uiText('collaboration:addBotNamed', { name: bot.name })}
                  onClick={() => void add(bot)}
                >
                  {adding === bot.id ? (
                    <Loader2 className="spin" size={15} aria-hidden />
                  ) : (
                    <Plus size={15} aria-hidden />
                  )}
                  {uiText('collaboration:addToGroup')}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

import { X } from 'lucide-react';
import type { ChatAppContext } from '../../../shared/app-connections';
import { isSharedBot } from '../../../shared/shared-bots';
import type { BotAgent, Message, Skill } from '../../../shared/types';
import { mentionedUsers, type ComposerState } from '../chatDrafts';
import type { GroupPerson } from '../groupCollaboration';
import { uiText } from '../i18n';
import { skillDisplayName } from '../skillVersions';

export function groupComposerDestination(
  draft: ComposerState,
  members: BotAgent[],
  roster: readonly GroupPerson[] | undefined,
  quote: Pick<Message, 'kind' | 'agentId'> | undefined,
) {
  const { mentions, agentId } = draft;
  const targets = mentions
    ? 'everyone' in mentions
      ? members.map((bot) => bot.id)
      : mentions.agentIds
    : [agentId ?? (quote?.kind === 'website_project' ? quote.agentId : undefined)];
  const notified = mentionedUsers(draft);
  return {
    bots: targets.flatMap((id) =>
      id ? [members.find((bot) => bot.id === id)?.name ?? 'Bot'] : [],
    ),
    people: roster?.filter((person) => notified.includes(person.userId)).map(({ name }) => name),
  };
}

export function ComposerBotTargets({
  draft,
  members,
  unavailable,
  onRemove,
}: {
  draft: ComposerState;
  members: BotAgent[];
  unavailable: boolean;
  onRemove: (id?: string, name?: string) => void;
}) {
  const { mentions, agentId } = draft;
  const audience = mentions
    ? 'everyone' in mentions
      ? [undefined]
      : mentions.agentIds
    : agentId
      ? [agentId]
      : [];
  if (!audience.length) return null;
  return (
    <div className="attachment-tray" role="status">
      {audience.map((id) => {
        const name = id ? members.find((agent) => agent.id === id)?.name : 'everyone';
        const label = name ? `@${name}` : uiText('workspace:text_9260b658c908');
        return (
          <span key={id ?? 'everyone'}>
            {label}
            <button
              type="button"
              aria-label={uiText('workspace:composerMentionRemove', { name: label })}
              onClick={() => onRemove(id, name)}
            >
              <X size={13} />
            </button>
          </span>
        );
      })}
      {unavailable && <small>{uiText('workspace:composerMentionUnavailable')}</small>}
    </div>
  );
}

export function composerSkill(
  draft: ComposerState,
  skills: Skill[] | undefined,
  members: BotAgent[],
) {
  const skill = skills?.find((candidate) => candidate.id === draft.skillId);
  const available =
    skill?.status === 'active' &&
    skill.agentId === draft.agentId &&
    members.some((bot) => bot.id === skill.agentId && !isSharedBot(bot));
  return { skill, skillUnavailable: !!draft.skillId && !available };
}

export function ComposerContexts({
  app,
  appUnavailable,
  sharedGroup,
  selectedSkillId,
  skill,
  skillUnavailable,
  onRemoveApp,
  onRemoveSkill,
}: {
  app?: ChatAppContext;
  appUnavailable: boolean;
  sharedGroup?: boolean;
  selectedSkillId?: string;
  skill?: Skill;
  skillUnavailable: boolean;
  onRemoveApp: () => void;
  onRemoveSkill: () => void;
}) {
  if (!app && !selectedSkillId) return null;
  return (
    <div className="attachment-tray" role="status">
      {app && (
        <>
          <span title={uiText('workspace:composerAppHelp')}>
            {uiText('workspace:composerAppSelected', { name: app.name })}
            <button
              type="button"
              aria-label={uiText('workspace:composerAppRemove', { name: app.name })}
              onClick={onRemoveApp}
            >
              <X size={13} />
            </button>
          </span>
          {appUnavailable && (
            <small>
              {uiText(
                sharedGroup
                  ? 'workspace:composerPrivateToolInGroup'
                  : 'workspace:composerAppUnavailable',
              )}
            </small>
          )}
        </>
      )}
      {selectedSkillId && (
        <>
          <span title={uiText('workspace:composerSkillHelp')}>
            {skill
              ? uiText('workspace:composerSkillSelected', {
                  name: skillDisplayName(skill),
                  version: skill.version,
                })
              : uiText('workspace:composerSkillSelection')}
            <button
              type="button"
              aria-label={uiText('workspace:composerSkillRemove')}
              onClick={onRemoveSkill}
            >
              <X size={13} />
            </button>
          </span>
          {skillUnavailable && (
            <small>
              {uiText(
                sharedGroup
                  ? 'workspace:composerPrivateToolInGroup'
                  : 'workspace:composerSkillUnavailable',
              )}
            </small>
          )}
        </>
      )}
    </div>
  );
}

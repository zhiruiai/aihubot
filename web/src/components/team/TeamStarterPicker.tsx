import { useId, useState } from 'react';
import { ChevronRight, Layers3 } from 'lucide-react';
import { Avatar, GroupAvatar } from '../Avatar';
import type { BotTeamDraft, CreateBotTeamPlan } from '../../../../shared/bot-team-plans';
import catalog from '../../../../shared/team-starter-templates.json';
import { currentLanguage, uiText } from '../../i18n';
import type { ExistingTeams } from './types';
import { isFoundationSkill } from '../../foundationSkills';
import { StarterCapabilitySummary } from '../StarterCapabilitySummary';
import { localPacks, starterTeamMemberPacks } from '../../starterSkillPacks';
import '../SmartTeamPanel.css';

const categories = {
  general: 'workspace:teamStarterGeneral',
  primary: 'workspace:teamStarterPrimary',
  middle: 'workspace:teamStarterMiddle',
  high: 'workspace:teamStarterHigh',
} as const;
type Category = keyof typeof categories;
type TeamStarter = { id: string; stage?: Exclude<Category, 'general'>; draft: BotTeamDraft };
export type TeamStarterSelection = NonNullable<CreateBotTeamPlan['template']> & { summary: string };

export function TeamStarterPicker({
  disabled,
  onUse,
  onUseAndOpen,
  hideHeading,
  existingTeams,
}: {
  disabled: boolean;
  onUse?: (selection: TeamStarterSelection) => void;
  onUseAndOpen?: (selection: TeamStarterSelection, reviewedDraft: BotTeamDraft) => void;
  hideHeading?: boolean;
  existingTeams?: ExistingTeams;
}) {
  const [id, setId] = useState('');
  const [category, setCategory] = useState<Category>('general');
  const pickerId = useId();
  const language = currentLanguage();
  const teams = (catalog[language] as TeamStarter[]).filter(
    (team) => (team.stage ?? 'general') === category,
  );
  const selected = teams.find((team) => team.id === id);
  const previewId = `${pickerId}-preview`;
  const preview = selected && (
    <div
      id={previewId}
      className="team-starter-preview"
      role="region"
      aria-labelledby={`${pickerId}-${selected.id}`}
    >
      {existingTeams?.conversations
        .filter((chat) => chat.isGroup && chat.teamBrief?.starterTemplateId === selected.id)
        .map((chat) => (
          <button
            key={chat.id}
            type="button"
            className="team-starter-existing"
            disabled={disabled}
            onClick={() => existingTeams.open(chat)}
          >
            {uiText('workspace:teamStarterOpenExisting', { title: chat.title })}
            <ChevronRight size={15} aria-hidden="true" />
          </button>
        ))}
      {(onUse || onUseAndOpen) && (
        <div className="smart-team-actions">
          {onUseAndOpen && (
            <button
              type="button"
              className="primary-button"
              disabled={disabled}
              onClick={() =>
                onUseAndOpen(
                  { id: selected.id, language, summary: selected.draft.summary },
                  selected.draft,
                )
              }
            >
              {uiText('workspace:teamStarterUseAndOpen')}
            </button>
          )}
          {onUse && (
            <button
              type="button"
              className="secondary-button"
              disabled={disabled}
              onClick={() => onUse({ id: selected.id, language, summary: selected.draft.summary })}
            >
              {uiText('workspace:teamStarterUse')}
            </button>
          )}
          <small>{uiText('workspace:teamStarterHelp')}</small>
        </div>
      )}
      <ul className="team-starter-roles">
        {selected.draft.members.map((member) => {
          if (member.kind !== 'create') return null;
          const skills = starterTeamMemberPacks(selected.id, member.key, language).filter(
            ({ id }) => !isFoundationSkill(id),
          );
          return (
            <li key={member.key}>
              <Avatar agent={member} size={30} />
              <div className="team-starter-member-copy">
                <div className="team-starter-member-name">
                  <strong>{member.name}</strong>
                  {selected.draft.leadKey === member.key && (
                    <small>{uiText('workspace:teamStarterLead')}</small>
                  )}
                </div>
                <span>{member.role}</span>
                <p>{member.assignment}</p>
                {skills.length > 0 && (
                  <p className="team-starter-role-skills">
                    {uiText('workspace:roleSkillNames', {
                      names: skills.map((pack) => pack.name).join(' · '),
                    })}
                  </p>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <StarterCapabilitySummary skills={localPacks([], language)} />
    </div>
  );

  return (
    <section className="team-starter-picker" aria-label={uiText('workspace:teamStarterTitle')}>
      {!hideHeading && (
        <div className="team-starter-heading">
          <Layers3 size={17} aria-hidden="true" />
          <h3>{uiText('workspace:teamStarterTitle')}</h3>
        </div>
      )}
      <div
        className="team-starter-categories"
        role="group"
        aria-label={uiText('workspace:starterCategory')}
      >
        {(Object.keys(categories) as Category[]).map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={key === category}
            disabled={disabled}
            onClick={() => {
              if (key === category) return;
              setCategory(key);
              setId('');
            }}
          >
            {uiText(categories[key])}
          </button>
        ))}
      </div>
      <ul className="team-starter-options">
        {teams.map((team) => {
          const expanded = id === team.id;
          const rowId = `${pickerId}-${team.id}`;
          return (
            <li key={team.id} className="team-starter-item">
              <div className="team-starter-row" data-expanded={expanded}>
                <GroupAvatar
                  agents={team.draft.members.flatMap((member) =>
                    member.kind === 'create' ? [{ ...member, id: member.key }] : [],
                  )}
                  size={42}
                />
                <div className="team-starter-identity">
                  <button
                    id={rowId}
                    type="button"
                    className="team-starter-option"
                    aria-expanded={expanded}
                    aria-controls={expanded ? previewId : undefined}
                    aria-describedby={`${rowId}-summary`}
                    disabled={disabled}
                    onClick={() => setId(expanded ? '' : team.id)}
                  >
                    {team.draft.title}
                  </button>
                  <p id={`${rowId}-summary`}>{team.draft.summary}</p>
                </div>
                <ChevronRight className="team-starter-option-arrow" size={16} aria-hidden="true" />
              </div>
              {expanded && preview}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

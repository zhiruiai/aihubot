import { useState } from 'react';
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
  const language = currentLanguage();
  const teams = (catalog[language] as TeamStarter[]).filter(
    (team) => (team.stage ?? 'general') === category,
  );
  const selected = teams.find((team) => team.id === id);
  return (
    <section className="team-starter-picker" aria-label={uiText('workspace:teamStarterTitle')}>
      {!hideHeading && (
        <div className="team-starter-heading">
          <Layers3 size={17} aria-hidden="true" />
          <h3>{uiText('workspace:teamStarterTitle')}</h3>
        </div>
      )}
      {(onUse || onUseAndOpen) && (
        <p className="field-help">{uiText('workspace:teamStarterHelp')}</p>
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
      <div className="team-starter-options">
        {teams.map((team) => (
          <button
            type="button"
            className="team-starter-option"
            key={team.id}
            aria-pressed={id === team.id}
            disabled={disabled}
            onClick={() => setId(id === team.id ? '' : team.id)}
          >
            <GroupAvatar
              agents={team.draft.members.flatMap((member) =>
                member.kind === 'create' ? [{ ...member, id: member.key }] : [],
              )}
              size={38}
            />
            <strong>{team.draft.title}</strong>
            <ChevronRight className="team-starter-option-arrow" size={15} aria-hidden="true" />
          </button>
        ))}
      </div>
      {selected && (
        <div className="team-starter-preview" aria-label={selected.draft.title}>
          {existingTeams?.conversations
            .filter((chat) => chat.isGroup && chat.teamBrief?.starterTemplateId === selected.id)
            .map((chat) => (
              <button
                key={chat.id}
                type="button"
                className="secondary-button"
                disabled={disabled}
                onClick={() => existingTeams.open(chat)}
              >
                {uiText('workspace:teamStarterOpenExisting', { title: chat.title })}
                <ChevronRight size={15} aria-hidden="true" />
              </button>
            ))}
          <p className="team-starter-summary">{selected.draft.summary}</p>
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
                  onClick={() =>
                    onUse({ id: selected.id, language, summary: selected.draft.summary })
                  }
                >
                  {uiText('workspace:teamStarterUse')}
                </button>
              )}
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
                  <Avatar agent={member} size={36} />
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
                      <p>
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
      )}
    </section>
  );
}

import { isFoundationSkill } from '../../foundationSkills';
import { uiText } from '../../i18n';
import { ChevronDown, Trash2 } from 'lucide-react';
import { GROUP_MIN_MEMBERS } from '../../../../shared/group-members';
import { newBotProfileDraft } from '../../botProfiles';
import { Avatar } from '../Avatar';
import { BotProfileFields } from '../BotProfileFields';
import '../SmartTeamPanel.css';
import { type SmartTeamModel } from './types';
import { matchesTeamStarterMember } from './reviewedTeamStarter';
export function SmartTeamMembersView({
  draft,
  plan,
  props,
  update,
  locked,
  avatarEdits,
  commitRequest,
  latest,
  newMemberDrafts,
  invalidateCatalogPreview,
  dirty,
  goalChanged,
  busy,
  scope,
  running,
  catalogRequestRef,
  uncertainRef,
  setDraft,
  setNotice,
}: Pick<
  SmartTeamModel,
  | 'draft'
  | 'plan'
  | 'props'
  | 'update'
  | 'locked'
  | 'avatarEdits'
  | 'commitRequest'
  | 'latest'
  | 'newMemberDrafts'
  | 'invalidateCatalogPreview'
  | 'dirty'
  | 'goalChanged'
  | 'busy'
  | 'scope'
  | 'running'
  | 'catalogRequestRef'
  | 'uncertainRef'
  | 'setDraft'
  | 'setNotice'
>) {
  if (!draft) return null;
  return (
    <ul className="smart-team-members">
      {draft.members.map((member, index) => {
        const prior = plan?.draft?.members.find((item) => item.key === member.key);
        const starterSkills =
          prior && matchesTeamStarterMember(prior, member)
            ? plan?.starterSkills?.[member.key]?.filter(({ id }) => !isFoundationSkill(id))
            : undefined;
        const agent =
          member.kind === 'reuse'
            ? props.agents.find((item) => item.id === member.agentId)
            : member;
        const patch = (next: typeof member) =>
          update({
            ...draft,
            members: draft.members.map((item) => (item.key === member.key ? next : item)),
          });
        return (
          <li className="smart-team-member" key={member.key}>
            <details className="smart-team-member-disclosure">
              <summary>
                <Avatar agent={agent} size={34} userId={props.userId} />
                <span className="smart-team-member-copy">
                  <span className="smart-team-member-identity">
                    <strong>{agent?.name || uiText('bots:text_45bf847b470d')}</strong>
                    {agent?.role && agent.role !== agent.name && <span>{agent.role}</span>}
                  </span>
                  <span className="smart-team-member-assignment">
                    {member.assignment || uiText('workspace:smartTeamAddAssignment')}
                  </span>
                  {!!starterSkills?.length && (
                    <span className="smart-team-member-skills">
                      {uiText('workspace:roleSkillNames', {
                        names: starterSkills.map((skill) => skill.name).join(' · '),
                      })}
                    </span>
                  )}
                </span>
                <span className="smart-team-member-tags">
                  {member.key === draft.leadKey && (
                    <span className="smart-team-member-lead">
                      {uiText('bots:text_a525346277ed')}
                    </span>
                  )}
                  <span data-member-kind={member.kind}>
                    {uiText(
                      member.kind === 'reuse'
                        ? 'workspace:smartTeamReuse'
                        : 'workspace:smartTeamCreate',
                    )}
                  </span>
                </span>
                <ChevronDown size={15} className="smart-team-disclosure-arrow" aria-hidden="true" />
              </summary>
              <div className="smart-team-member-editor">
                <label>
                  {uiText('bots:text_c15b9e74e7bd')}
                  <select
                    disabled={locked || avatarEdits.pending || !!commitRequest.current}
                    value={member.kind === 'reuse' ? member.agentId : 'new'}
                    onChange={(event) => {
                      if (latest.current.draft !== draft) return;
                      if (member.kind === 'create')
                        newMemberDrafts.current.set(member.key, { ...member });
                      patch(
                        event.target.value === 'new'
                          ? {
                              ...(newMemberDrafts.current.get(member.key) ||
                                newBotProfileDraft(props.avatarBodyColor)),
                              key: member.key,
                              kind: 'create',
                              assignment: member.assignment,
                            }
                          : {
                              key: member.key,
                              kind: 'reuse',
                              agentId: event.target.value,
                              assignment: member.assignment,
                            },
                      );
                    }}
                  >
                    <option value="new">{uiText('bots:text_49542924a2cc')}</option>
                    {props.agents.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name} · {item.role}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {uiText('bots:text_919ff0cdb92f')}
                  <textarea
                    rows={3}
                    maxLength={2000}
                    disabled={locked || !!commitRequest.current}
                    value={member.assignment}
                    onChange={(event) => patch({ ...member, assignment: event.target.value })}
                  />
                </label>
                <button
                  type="button"
                  className="text-button smart-team-remove-member"
                  aria-label={uiText('bots:text_ed35fa4648e8', { value0: index + 1 })}
                  disabled={
                    locked ||
                    avatarEdits.pending ||
                    !!commitRequest.current ||
                    draft.members.length <= GROUP_MIN_MEMBERS
                  }
                  onClick={() => {
                    if (latest.current.draft !== draft || draft.members.length <= GROUP_MIN_MEMBERS)
                      return;
                    const members = draft.members.filter((item) => item.key !== member.key);
                    newMemberDrafts.current.delete(member.key);
                    update({
                      ...draft,
                      members,
                      leadKey: draft.leadKey === member.key ? members[0].key : draft.leadKey,
                    });
                  }}
                >
                  <Trash2 size={15} aria-hidden="true" />
                  {uiText('workspace:smartTeamRemoveMember')}
                </button>
                {member.kind === 'create' && (
                  <details className="smart-team-member-profile">
                    <summary>{uiText('bots:text_36b393923130')}</summary>
                    <div className="dialog-form">
                      <BotProfileFields
                        modelSelection
                        key={avatarEdits.resetKey}
                        draft={member}
                        disabled={locked || !!commitRequest.current}
                        workspaceId={props.workspaceId}
                        userId={props.userId}
                        onAvatarActivity={(value) => {
                          if (value.pending || value.busy) invalidateCatalogPreview();
                          avatarEdits.set(member.key, value);
                          latest.current.props.onDirty(
                            dirty ||
                              goalChanged ||
                              avatarEdits.current().pending ||
                              avatarEdits.current().changed,
                          );
                          latest.current.props.onBusy(busy || avatarEdits.current().busy);
                        }}
                        onAvatarChange={(profile) => {
                          if (
                            !scope.current(scope.ticket()) ||
                            running.current ||
                            commitRequest.current ||
                            catalogRequestRef.current ||
                            latest.current.props.disabled ||
                            uncertainRef.current
                          )
                            return;
                          invalidateCatalogPreview();
                          avatarEdits.markChanged();
                          latest.current.props.onDirty(true);
                          setDraft((current) =>
                            current
                              ? {
                                  ...current,
                                  members: current.members.map((item) =>
                                    item.key === member.key && item.kind === 'create'
                                      ? { ...item, ...profile }
                                      : item,
                                  ),
                                }
                              : current,
                          );
                          setNotice('');
                        }}
                        onChange={(profile) => patch({ ...member, ...profile })}
                      />
                    </div>
                  </details>
                )}
              </div>
            </details>
          </li>
        );
      })}
    </ul>
  );
}

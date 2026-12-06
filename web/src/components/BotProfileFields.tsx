import { useState, type ReactNode } from 'react';
import { uiText } from '../i18n';
import type { BotProfileDraft } from '../botProfiles';
import type { AvatarEditActivity } from '../avatarImages';
import { ChevronDown, Pencil } from 'lucide-react';
import { Avatar } from './Avatar';
import { AvatarPicker } from './AvatarPicker';
import { BotModelSelect } from './BotModelSelect';
import { CreateBotAvatar } from './creation/CreateBotAvatar';
import './BotProfiles.css';
export function BotProfileFields({
  draft,
  preserveRoleColor = false,
  onChange,
  disabled = false,
  section = 'all',
  workspaceId,
  locationWorkspace,
  userId,
  onAvatarActivity,
  onAvatarChange,
  modelSelection = false,
  compactCreation = false,
  children,
}: {
  draft: BotProfileDraft;
  preserveRoleColor?: boolean;
  onChange: (draft: BotProfileDraft) => void;
  disabled?: boolean;
  section?: 'profile' | 'instructions' | 'all';
  workspaceId?: string;
  locationWorkspace?: () => string | undefined;
  userId?: string;
  onAvatarActivity?: (activity: AvatarEditActivity) => void;
  onAvatarChange?: (patch: Partial<BotProfileDraft>) => void;
  modelSelection?: boolean;
  compactCreation?: boolean;
  children?: ReactNode;
}) {
  const [workOpen, setWorkOpen] = useState(
    !!(draft.role || draft.instructions || draft.description),
  );
  const changeAvatar = (patch: Partial<BotProfileDraft>) =>
    onAvatarChange ? onAvatarChange(patch) : onChange({ ...draft, ...patch });
  const picker = (
    <AvatarPicker
      showPreview={!compactCreation}
      preserveRoleColor={preserveRoleColor}
      draft={draft}
      locationWorkspace={locationWorkspace}
      disabled={disabled}
      workspaceId={workspaceId}
      userId={userId}
      onActivity={onAvatarActivity}
      onChange={changeAvatar}
    />
  );
  const avatar = (
    <details className="bot-avatar-disclosure">
      <summary>
        <span className="bot-avatar-sample">
          <Avatar agent={draft} size={40} />
          <Pencil size={12} aria-hidden="true" />
        </span>
        <span>{uiText('workspace:editBotAvatar')}</span>
        <ChevronDown size={15} aria-hidden="true" />
      </summary>
      {picker}
    </details>
  );
  const nameField = (
    <label>
      {uiText('bots:text_194154ae5bca')}
      <input
        required
        maxLength={40}
        disabled={disabled}
        value={draft.name}
        onChange={(event) => onChange({ ...draft, name: event.target.value })}
        placeholder={uiText('bots:text_3790971df7ee')}
      />
    </label>
  );
  const roleField = (
    <label>
      {uiText('bots:text_447f856340eb')}
      <input
        required={!compactCreation}
        maxLength={80}
        disabled={disabled}
        value={draft.role}
        onChange={(event) => onChange({ ...draft, role: event.target.value })}
        placeholder={uiText(
          compactCreation ? 'workspace:createBotDefaultRole' : 'bots:text_617e8e96f4d1',
        )}
      />
    </label>
  );
  const options = (
    <>
      <label>
        {uiText('bots:text_8131eafd0239')}
        <textarea
          rows={3}
          maxLength={1000}
          disabled={disabled}
          value={draft.description}
          onChange={(event) => onChange({ ...draft, description: event.target.value })}
          placeholder={uiText('bots:text_d3a302e11fd8')}
        />
      </label>
      {modelSelection && (
        <BotModelSelect
          key={`${workspaceId || ''}:${userId || ''}`}
          workspaceId={workspaceId}
          userId={userId}
          value={draft.modelProfileId}
          disabled={disabled}
          onChange={(modelProfileId) => onChange({ ...draft, modelProfileId })}
        />
      )}
    </>
  );
  const instructions = (
    <>
      <label>
        {uiText('bots:text_f34d18b15b71')}
        <textarea
          rows={compactCreation ? 4 : 7}
          maxLength={16000}
          disabled={disabled}
          value={draft.instructions}
          onChange={(event) => onChange({ ...draft, instructions: event.target.value })}
          placeholder={uiText('bots:text_61a0c648b23c')}
        />
      </label>
      {!compactCreation && <p className="field-help">{uiText('bots:text_4e76a9aae809')}</p>}
    </>
  );
  if (compactCreation)
    return (
      <>
        <CreateBotAvatar
          draft={draft}
          disabled={disabled}
          picker={picker}
          onChange={changeAvatar}
        />
        <div className="bot-create-identity bot-create-name">{nameField}</div>
        <details
          className="bot-create-options"
          open={workOpen}
          onToggle={(event) => setWorkOpen(event.currentTarget.open)}
        >
          <summary>
            {uiText('workspace:createBotWorkOptions')}
            <ChevronDown size={15} aria-hidden="true" />
          </summary>
          <div className="dialog-form">
            {roleField}
            {instructions}
            {options}
            {children}
          </div>
        </details>
      </>
    );
  return (
    <>
      {section !== 'instructions' && (
        <>
          <div className="bot-create-identity">
            {nameField}
            {roleField}
          </div>
          {avatar}
          {options}
        </>
      )}
      {section !== 'profile' && instructions}
    </>
  );
}

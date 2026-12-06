import { Box, UserPlus, Users } from 'lucide-react';
import type { ReactNode } from 'react';
import { PersonInitial } from '../components/PersonInitial';
import { Avatar } from '../components/Avatar';
import { uiText } from '../i18n';
import type { ComposerChoice } from './useComposerCommands';

export function composerChoiceLabel(item: ComposerChoice, recruiterPending?: boolean) {
  let icon: ReactNode, title: string, detail: string | undefined, type: string;
  switch (item.kind) {
    case 'personMention':
      icon = (
        <PersonInitial
          name={item.person.name}
          userId={item.person.userId}
          avatarVersion={item.person.avatarVersion}
        />
      );
      title = item.person.name;
      type = uiText('collaboration:person');
      break;
    case 'everyoneMention':
      icon = <Users size={17} />;
      title = '@everyone';
      type = uiText('workspace:composerEveryone');
      break;
    case 'recruiterNavigation':
      icon = <UserPlus size={17} />;
      title = uiText('workspace:composerRecruiterTitle');
      type = uiText(
        recruiterPending ? 'workspace:composerRecruiterOpening' : 'workspace:composerRecruiterOpen',
      );
      break;
    case 'mention':
      icon = <Avatar agent={item.agent} size={22} />;
      title = item.agent.name;
      detail = item.agent.role;
      type = 'Bot';
      break;
    case 'skill':
      icon = <Box size={17} />;
      title = item.title;
      detail = item.description;
      type = uiText('workspace:composerSkillKind');
      break;
  }
  return (
    <>
      <span aria-hidden="true" className="composer-choice-icon">
        {icon}
      </span>
      <span className="composer-choice-content">
        <strong>{title}</strong>
        {detail && <small>{detail}</small>}
      </span>
      <small className="composer-choice-kind">{type}</small>
    </>
  );
}

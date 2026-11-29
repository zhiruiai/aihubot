import { currentLanguage, uiText } from '../i18n';
import './ComposerDestination.css';

export function ComposerDestination({
  id,
  privateChat,
  people = [],
  bots = [],
}: {
  id: string;
  privateChat?: boolean;
  people?: string[];
  bots?: string[];
}) {
  const names = new Intl.ListFormat(currentLanguage());
  return (
    <div className="composer-destination" id={id} role="status">
      <span>
        {uiText(privateChat ? 'collaboration:directConversation' : 'collaboration:groupMessage')}
      </span>
      {!!people.length && (
        <span>{uiText('collaboration:notifyPeople', { names: names.format(people) })}</span>
      )}
      {!!bots.length && (
        <span>{uiText('collaboration:askBot', { names: names.format(bots) })}</span>
      )}
    </div>
  );
}

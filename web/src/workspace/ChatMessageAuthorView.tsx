import { displayAvatarColor } from '../../../shared/avatar-palette';
import { uiText } from '../i18n';
import { personDisplayName } from '../personAvatarIdentity';

export function ChatMessageAuthorView({
  name,
  color,
  removed = false,
  showBot = false,
  ownerName,
}: {
  name?: string;
  color?: string;
  removed?: boolean;
  showBot?: boolean;
  ownerName?: string;
}) {
  const owner = ownerName && personDisplayName(ownerName);
  const byline = owner ? uiText('collaboration:ownedBotByline', { name: owner }) : 'Bot';
  return (
    <div
      className="message-author"
      style={{ color: `color-mix(in srgb, ${displayAvatarColor(color)} 40%, var(--text))` }}
    >
      <span>{name}</span>
      {showBot && byline !== name && <small>{byline}</small>}
      {removed && <span className="removed-author">{uiText('workspace:text_174688c755b9')}</span>}
    </div>
  );
}

import { ArrowUp } from 'lucide-react';
import type { BotAgent, Conversation } from '../../../shared/types';
import { Avatar } from '../components/Avatar';
import { ConversationGroupAvatar } from '../components/ConversationTypeAvatar';
import { uiText } from '../i18n';
import { systemBotPrompt } from '../systemBots';

export function ChatStarter({
  lead,
  group,
  members,
  choose,
  study,
  includeParentPrompt,
}: {
  lead?: BotAgent;
  group?: Conversation;
  members?: BotAgent[];
  study?: boolean;
  includeParentPrompt?: boolean;
  choose: (prompt: string) => void;
}) {
  const systemPrompt = systemBotPrompt(lead?.systemBot);
  const choices = study
    ? [
        {
          label: uiText('workspace:studyBringProblem'),
          draft: uiText('workspace:studyProblemDraft'),
        },
        ...(includeParentPrompt
          ? [
              {
                label: uiText('workspace:studyParent'),
                draft: uiText('workspace:studyParentDraft'),
              },
            ]
          : []),
      ]
    : (systemPrompt
        ? [systemPrompt]
        : [
            uiText('workspace:text_4a7b2a8febae'),
            uiText('workspace:text_418ceb9c923a'),
            uiText('workspace:text_69a9881ceaa9'),
          ]
      ).map((draft) => ({ label: draft, draft }));
  return (
    <div className="empty-conversation">
      {group && members ? (
        <ConversationGroupAvatar conversation={group} agents={members} size={76} />
      ) : (
        <Avatar agent={lead} size={76} />
      )}
      <h2>
        {group
          ? group.title
          : lead
            ? uiText('workspace:text_47c4d56f3453', { value0: lead.name })
            : uiText('workspace:text_deb73cbe990c')}
      </h2>
      <p>
        {group?.teamBrief?.summary || lead?.description || uiText('workspace:text_c892f4226aae')}
      </p>
      <div className="starter-prompts">
        {choices.map(({ label, draft }) => (
          <button key={label} type="button" onClick={() => choose(draft)}>
            {label}
            <ArrowUp size={13} />
          </button>
        ))}
      </div>
    </div>
  );
}

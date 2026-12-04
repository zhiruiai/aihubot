import { ArrowUp } from 'lucide-react';
import type { BotAgent, Conversation } from '../../../shared/types';
import { Avatar, GroupAvatar } from '../components/Avatar';
import { uiText } from '../i18n';
import { systemBotPrompt } from '../systemBots';

export function ChatStarter({
  lead,
  group,
  members,
  choose,
  study,
}: {
  lead?: BotAgent;
  group?: Conversation;
  members?: BotAgent[];
  study?: boolean;
  choose: (prompt: string) => void;
}) {
  const systemPrompt = systemBotPrompt(lead?.systemBot);
  return (
    <div className="empty-conversation">
      {group && members ? (
        <GroupAvatar agents={members} size={76} />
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
        {(study
          ? [uiText('workspace:studyBringProblem')]
          : systemPrompt
            ? [systemPrompt]
            : [
                uiText('workspace:text_4a7b2a8febae'),
                uiText('workspace:text_418ceb9c923a'),
                uiText('workspace:text_69a9881ceaa9'),
              ]
        ).map((prompt) => (
          <button
            key={prompt}
            type="button"
            onClick={() => choose(study ? uiText('workspace:studyProblemDraft') : prompt)}
          >
            {prompt}
            <ArrowUp size={13} />
          </button>
        ))}
      </div>
    </div>
  );
}

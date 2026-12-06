import { ArrowUpRight, Pencil } from 'lucide-react';
import type { BotAgent } from '../../../shared/types';
import { Avatar } from '../components/Avatar';
import { uiText } from '../i18n';
import { systemBotPrompt } from '../systemBots';
import './BotFirstTasks.css';

function choicesFor(bot: BotAgent) {
  const systemPrompt = systemBotPrompt(bot.systemBot);
  if (systemPrompt) return [[systemPrompt, systemPrompt]];
  const role = `${bot.role} ${bot.name}`;
  if (/产品经理|产品策划|product manager|product owner/i.test(role))
    return [
      [uiText('workspace:firstBotProductPrd'), uiText('workspace:firstBotProductPrdDraft')],
      [
        uiText('workspace:firstBotProductResearch'),
        uiText('workspace:firstBotProductResearchDraft'),
      ],
      [uiText('workspace:firstBotProductRoadmap'), uiText('workspace:firstBotProductRoadmapDraft')],
    ];
  if (/老师|教师|家教|辅导|tutor|teacher/i.test(role))
    return [
      [uiText('workspace:firstBotTutorLesson'), uiText('settings:firstUseDraftLearn')],
      [uiText('workspace:firstBotTutorPractice'), uiText('workspace:firstBotTutorPracticeDraft')],
    ];
  if (/程序员|开发|软件工程|developer|software engineer|coding/i.test(role))
    return [
      [uiText('workspace:firstBotDeveloperPlan'), uiText('settings:firstUseDraftDevelop')],
      [
        uiText('workspace:firstBotDeveloperReview'),
        uiText('workspace:firstBotDeveloperReviewDraft'),
      ],
    ];
  return [
    [uiText('workspace:firstBotTaskPlan'), uiText('workspace:firstBotTaskPlanDraft')],
    [uiText('workspace:firstBotTaskMaterials'), uiText('workspace:firstBotTaskMaterialsDraft')],
  ];
}

export function BotFirstTasks({
  bot,
  hasDraft,
  choose,
  editIdentity,
}: {
  bot: BotAgent;
  hasDraft: boolean;
  choose: (prompt: string) => void;
  editIdentity?: () => void;
}) {
  return (
    <section className="bot-first-tasks" aria-label={uiText('workspace:firstBotTaskTitle')}>
      <header className="bot-first-profile">
        <Avatar agent={bot} size={34} />
        <div>
          <strong>{bot.name}</strong>
          {!!bot.role && bot.role !== bot.name && <span>{bot.role}</span>}
        </div>
        {editIdentity && (
          <button
            type="button"
            aria-label={uiText('workspace:editBotIdentity')}
            onClick={editIdentity}
          >
            <Pencil size={15} aria-hidden="true" />
            <span>{uiText('workspace:editBotIdentity')}</span>
          </button>
        )}
      </header>
      {hasDraft ? (
        <p className="bot-first-greeting">{uiText('workspace:firstBotTaskDraftReady')}</p>
      ) : (
        <>
          <p className="bot-first-greeting">
            {bot.description || uiText('workspace:firstBotTaskGreeting', { name: bot.name })}
          </p>
          <div className="bot-first-choices">
            <h2>{uiText('workspace:firstBotTaskTitle')}</h2>
            {choicesFor(bot).map(([label, draft]) => (
              <button key={label} type="button" onClick={() => choose(draft)}>
                <span>{label}</span>
                <ArrowUpRight size={16} aria-hidden="true" />
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

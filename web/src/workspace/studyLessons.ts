import type { BotAgent, Conversation, Skill } from '../../../shared/types';
import { selectBotMention } from '../composerMentions';
import type { ComposerState } from '../chatDrafts';

export const studyLessons = [
  {
    templateId: 'school-grade-01',
    file: 'ten-frame.html',
    label: 'workspace:studyTenLabel',
    draft: 'workspace:studyTenDraft',
  },
  {
    templateId: 'school-grade-07',
    file: 'equation-balance.html',
    label: 'workspace:studyEquationLabel',
    draft: 'workspace:studyEquationDraft',
  },
] as const;

export type StudyLesson = (typeof studyLessons)[number];

export function studyTutorId(conversation: Conversation | undefined, skills: Skill[]) {
  if (!conversation?.isGroup) return undefined;
  const members =
    conversation.teamBrief?.starterTemplateId === 'study'
      ? conversation.agentIds.slice(0, 1)
      : conversation.agentIds;
  return skills.find(
    (skill) =>
      members.includes(skill.agentId) &&
      skill.status === 'active' &&
      skill.skillPackage?.root === 'pep-math-practice',
  )?.agentId;
}

export function reflectionDraft(
  previous: ComposerState,
  prompt: string,
  words?: string,
  tutor?: Pick<BotAgent, 'id' | 'name'>,
  sharedGroup = false,
): ComposerState {
  if (!words && previous.text.trim()) return previous;
  const reflection = prompt + '\n' + (words ?? '');
  const content = previous.text.trim() ? previous.text + '\n\n' + reflection : reflection;
  if (
    !tutor ||
    previous.agentId ||
    previous.mentions ||
    previous.replyTo ||
    previous.appContext ||
    previous.skillId ||
    Object.keys(previous.peopleMentions ?? {}).length
  )
    return { ...previous, text: content };
  return {
    ...selectBotMention(previous, tutor.id, true, sharedGroup),
    text: `@${tutor.name} ${content}`,
  };
}

export function lessonsForConversation(
  conversation: Conversation | undefined,
  skills: Skill[],
): readonly StudyLesson[] {
  const id = conversation?.teamBrief?.starterTemplateId;
  if (!conversation?.isGroup || !id) return [];
  const lessons =
    id === 'study' ? studyLessons : studyLessons.filter((lesson) => lesson.templateId === id);
  if (!lessons.length) return [];
  return studyTutorId(conversation, skills) ? lessons : [];
}

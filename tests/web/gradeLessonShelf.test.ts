import assert from 'node:assert/strict';
import test from 'node:test';
import type { Conversation, Skill } from '../../shared/types';
import { lessonsForConversation, reflectionDraft } from '../../web/src/workspace/studyLessons';
import { emptyComposer } from '../../web/src/chatDrafts';

function room(template: string): Conversation {
  return {
    id: 'room',
    title: 'Homework',
    isGroup: true,
    agentIds: ['lead', 'math'],
    pinned: false,
    unread: 0,
    updatedAt: '',
    teamBrief: {
      starterTemplateId: template,
      leadAgentId: 'lead',
      goal: '',
      summary: '',
      assignments: [],
    },
  };
}

test('grade rooms show only the matching activity when a member has its active math pack', () => {
  const skill = {
    agentId: 'math',
    status: 'active',
    skillPackage: { root: 'pep-math-practice' },
  } as Skill;
  const lessons = (template: string, installed: Skill[] = [skill]) =>
    lessonsForConversation(room(template), installed).map((lesson) => lesson.file);
  assert.deepEqual(lessons('school-grade-01'), ['ten-frame.html']);
  assert.deepEqual(lessons('school-grade-07'), ['equation-balance.html']);
  assert.deepEqual(lessons('school-grade-12'), []);
  assert.deepEqual(lessons('school-grade-07', [{ ...skill, status: 'disabled' }]), []);
  assert.deepEqual(lessons('school-grade-07', [{ ...skill, agentId: 'another-room' }]), []);
  assert.deepEqual(lessons('study', [{ ...skill, agentId: 'lead' }]), [
    'ten-frame.html',
    'equation-balance.html',
  ]);
});

test('returning a math answer addresses the teacher and respects explicit recipients', () => {
  const tutor = { id: 'math', name: '七年级数学老师' };
  const draft = reflectionDraft(emptyComposer(), '我的解法', '每一项都要乘 3', tutor);
  assert.equal(draft.text, '@七年级数学老师 我的解法\n每一项都要乘 3');
  assert.equal(draft.agentId, 'math');
  const shared = reflectionDraft(emptyComposer(), 'My steps', 'I multiply both terms', tutor, true);
  assert.deepEqual(shared.mentions, { agentIds: ['math'] });
  const explicit = { ...emptyComposer(), text: 'Earlier work', agentId: 'my-choice' };
  assert.equal(reflectionDraft(explicit, 'Retry', undefined, tutor), explicit);
  assert.deepEqual(reflectionDraft(explicit, 'Retry', '3x + 6', tutor), {
    ...explicit,
    text: 'Earlier work\n\nRetry\n3x + 6',
  });
});

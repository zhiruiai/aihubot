import assert from 'node:assert/strict';
import test from 'node:test';
import catalog from '../../shared/team-starter-templates.json';
import desktopPacks from '../../shared/starter-skill-packs.json';
import mobilePacks from '../../mobile/assets/templates/starter-skill-packs.json';
import { starterTeamMemberPacks } from '../../web/src/starterSkillPacks';

const grades = Array.from({ length: 12 }, (_, index) => index + 1);
const templateId = (grade: number) => `school-grade-${String(grade).padStart(2, '0')}`;

test('each school grade has a distinct bilingual roster and valid teacher profiles', () => {
  for (const language of ['zh-CN', 'en'] as const) {
    const teams = catalog[language].filter((entry) => entry.grade != null);
    assert.deepEqual(
      teams.map((team) => team.grade),
      grades,
    );
    const names = new Set<string>();
    const instructions = new Set<string>();
    for (const team of teams) {
      const { grade, draft } = team;
      assert.ok(grade);
      assert.equal(team.id, templateId(grade));
      assert.equal(team.stage, grade <= 6 ? 'primary' : grade <= 9 ? 'middle' : 'high');
      const keys = draft.members.map((member) => member.key);
      const translated = catalog[language === 'en' ? 'zh-CN' : 'en'].find(
        (item) => item.id === team.id,
      );
      assert.ok(translated);
      assert.deepEqual(
        keys,
        translated.draft.members.map((member) => member.key),
      );
      assert.equal(keys.length, new Set(keys).size);
      assert.ok(keys.length >= 2 && keys.length <= 6);
      assert.ok(keys.includes(draft.leadKey));
      assert.ok(keys.includes('chinese') && keys.includes('math'));
      if (grade >= 3) assert.ok(keys.includes('english'));
      for (const teacher of draft.members) {
        assert.equal(teacher.kind, 'create');
        assert.ok(teacher.name.length <= 38 && !names.has(teacher.name), teacher.name);
        names.add(teacher.name);
        assert.ok(teacher.role.length <= 80 && teacher.assignment && teacher.description);
        assert.ok(teacher.instructions && !instructions.has(teacher.instructions), teacher.name);
        instructions.add(teacher.instructions);
        assert.match(teacher.color, /^#[0-9a-f]{6}$/i);
      }
    }
  }
});

test('teacher skills resolve in both languages and textbook activities only reach matching math teachers', () => {
  assert.deepEqual(mobilePacks, desktopPacks);
  const workbook = desktopPacks.packs['homework-diagnosis'].artifact;
  assert.equal(workbook.path, 'assets/correction-card.md');
  assert.match(workbook.content, /学生自己的订正与解释/);
  assert.match(workbook.content, /Actual retry or pending/);
  for (const language of ['zh-CN', 'en'] as const) {
    for (const team of catalog[language].filter((entry) => entry.grade != null)) {
      for (const teacher of team.draft.members) {
        const skills = starterTeamMemberPacks(team.id, teacher.key, language);
        const ids = skills.map((skill) => skill.id);
        assert.ok(
          ids.includes('homework-diagnosis') && ids.includes('guided-learning'),
          teacher.name,
        );
        assert.ok(skills.every((skill) => skill.name && skill.description && skill.instructions));
        assert.equal(
          ids.includes('pep-math-practice'),
          teacher.key === 'math' && (team.grade === 1 || team.grade === 7),
          teacher.name,
        );
      }
    }
  }
});

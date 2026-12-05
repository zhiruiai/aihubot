import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import catalog from '../../shared/team-starter-templates.json';
import type { Conversation } from '../../shared/types';
import { groupCoverId, TeamCover } from '../../web/src/components/TeamCover';

test('every localized starter has distinct art and retains its identity after adoption or renaming', () => {
  const illustrations = new Set<string>();
  for (const { id } of catalog.en) {
    const markup = renderToStaticMarkup(createElement(TeamCover, { id, size: 32 }));
    const source = markup.match(/src="([^"]+)"/)?.[1];
    assert.ok(source && source.startsWith('data:image/svg+xml'), id);
    assert.equal(illustrations.has(source), false, id);
    illustrations.add(source);
    assert.ok(catalog['zh-CN'].some((team) => team.id === id));
    const brief: Conversation['teamBrief'] = {
      goal: '',
      summary: '',
      leadAgentId: '',
      assignments: [],
      starterTemplateId: id,
    };
    assert.equal(groupCoverId({ teamBrief: brief }), id);
    assert.equal(groupCoverId({ teamBrief: brief, hasOtherPeople: true }), undefined);
  }
  assert.equal(groupCoverId({}), undefined);
  assert.equal(
    renderToStaticMarkup(createElement(TeamCover, { id: 'unrecognized', size: 44 })),
    '',
  );
});

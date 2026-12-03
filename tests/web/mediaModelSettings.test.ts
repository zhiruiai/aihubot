import assert from 'node:assert/strict';
import test from 'node:test';
import { all, harness } from './fixtures/smartTeamSettingsFixture';

test('public media routes need no saved profile and only enable the selected output', async () => {
  const routes = { image: null, video: null };
  const publicModels = { image: 'Image demo', video: 'Video demo' };
  const writes: unknown[] = [];
  const busy: boolean[] = [];
  const ui = await harness(
    'web/src/components/modelSettings/MediaModelSettings.tsx',
    'MediaModelSettings',
    {
      routes,
      profiles: [],
      publicModels,
      locked: false,
      onSaving: (value: boolean) => busy.push(value),
      onSaved: (result: object) => ui.setProps({ routes: result }),
      scope: {
        ticket: () => 1,
        current: () => true,
        request: async (path: string, method: string, payload: object) => {
          writes.push({ path, method, payload });
          return { ...routes, ...payload };
        },
      },
    },
  );
  try {
    await ui.flush();
    const buttons = () => all(ui.tree, (node) => node.type === 'button');
    assert.equal(buttons()[0].props.disabled, true);
    all(ui.tree, (node) => node.type === 'select')[1].props.onChange({
      target: { value: 'huggingface-space' },
    });
    await ui.flush();
    assert.match(ui.copy, /Video demo/);
    assert.match(ui.copy, /公开 Space/);
    assert.equal(writes.length, 0);
    await all(ui.tree, (node) => node.type === 'form')[0].props.onSubmit({ preventDefault() {} });
    await ui.flush();
    assert.deepEqual(JSON.parse(JSON.stringify(writes)), [
      {
        path: '/media-models',
        method: 'PUT',
        payload: { video: { protocol: 'huggingface-space', model: 'Video demo' } },
      },
    ]);
    assert.deepEqual(busy, [true, false]);
    assert.equal(buttons()[0].props.disabled, true);
  } finally {
    ui.dispose();
  }
});

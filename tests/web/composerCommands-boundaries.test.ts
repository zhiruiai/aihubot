import test from 'node:test';
import assert from 'node:assert/strict';
import { composerFixture, skill, bot, peer } from './fixtures/composerCommandsFixture';
import type { ConnectedApp } from '../../shared/app-connections';

test('plugins and workspace actions stay outside the slash and mention pickers', async () => {
  const app: ConnectedApp = {
    id: 'app-linear',
    name: 'Linear',
    url: 'https://mcp.linear.app/mcp/readonly',
    authType: 'oauth',
    hasCredential: true,
    status: 'connected',
    toolCount: 2,
    revision: 'revision-a',
    createdAt: '',
  };
  const f = await composerFixture({ draft: '/', apps: [app], language: 'en' });
  try {
    await f.focus();
    assert.equal(f.options().length, 1);
    for (const trigger of ['/', '@']) {
      await f.type(trigger);
      assert.ok(f.option('Summarize'));
      assert.equal(f.option('Linear'), undefined);
      assert.equal(f.option('Settings'), undefined);
    }
    assert.ok(f.option('Birch'));
    await f.type('@Summ');
    await f.key('Enter');
    assert.equal(f.props.currentComposer.skillId, skill.id);
    assert.equal(f.props.currentComposer.agentId, bot.id);
  } finally {
    f.dispose();
  }
});

test('a member without active skills sees an empty slash picker', async () => {
  const f = await composerFixture({ member: true, skills: [] });
  try {
    await f.focus();
    assert.equal(f.options().length, 0);
    assert.equal(f.calls.includes('send'), false);
  } finally {
    f.dispose();
  }
});

test('a withdrawn skill invalidates an already rendered choice', async () => {
  const f = await composerFixture();
  try {
    await f.focus();
    const oldSkill = f.option('Summarize');
    await f.change({ skills: [{ ...skill, status: 'disabled' }], canManage: false });
    oldSkill.props.onClick();
    await f.flush();
    assert.equal(f.props.draft, '/');
    assert.equal(f.props.currentComposer.agentId, undefined);
    assert.equal(
      f.calls.some((call) => call.startsWith('modal:')),
      false,
    );
    assert.equal(f.calls.includes('send'), false);
  } finally {
    f.dispose();
  }
});

test('late menu handlers cannot change another account, conversation, draft or selected range', async () => {
  for (const change of ['account', 'conversation', 'draft', 'selection']) {
    const f = await composerFixture();
    try {
      await f.focus();
      const old = f.option('Summarize');
      if (change === 'account') f.switchIdentity();
      if (change === 'conversation') await f.change({ selected: 'other-chat' });
      if (change === 'draft') await f.type('/settings additional text');
      if (change === 'selection') f.field.setSelectionRange(0, 1);
      const before = f.props.draft;
      old.props.onClick();
      await f.flush();
      assert.equal(f.props.draft, before);
      assert.equal(f.props.currentComposer.skillId, undefined);
      assert.equal(f.calls.includes('send'), false);
    } finally {
      f.dispose();
    }
  }
});

test('readonly fields cannot select a shortcut or submit through Enter', async () => {
  const f = await composerFixture();
  try {
    await f.focus();
    const old = f.option('Summarize');
    f.field.readOnly = true;
    old.props.onClick();
    await f.key('Enter');
    assert.equal(f.props.draft, '/');
    assert.equal(f.props.currentComposer.skillId, undefined);
    assert.equal(f.calls.includes('send'), false);
  } finally {
    f.dispose();
  }
});

test('same-name group skills retain their owning Bot and explicit recipients narrow the list', async () => {
  const f = await composerFixture({
    skills: [skill, { ...skill, id: 'peer-skill', agentId: peer.id }],
  });
  try {
    await f.focus();
    const own = f.option('Aster'),
      other = f.option('Birch');
    assert.ok(own);
    assert.ok(other);
    other.props.onClick();
    await f.flush();
    assert.equal(f.props.currentComposer.agentId, peer.id);
    assert.equal(f.calls.includes('send'), false);
    await f.type('/');
    assert.equal(f.option('Aster'), undefined);
    assert.ok(f.option('Birch'));
    await f.change({ currentComposer: { ...f.props.currentComposer, agentId: bot.id } });
    assert.ok(f.option('Aster'));
    assert.equal(f.option('Birch'), undefined);
  } finally {
    f.dispose();
  }
});

test('English slash commands preserve a local skill name and the user’s draft', async () => {
  const f = await composerFixture({ language: 'en' });
  try {
    await f.focus();
    assert.equal(f.option('Settings'), undefined);
    assert.equal(f.option('Routines'), undefined);
    await f.type('Review this /Summ');
    f.option('Summarize').props.onClick();
    await f.flush();
    assert.equal(f.props.draft, 'Review this ');
    assert.equal(f.props.currentComposer.skillId, skill.id);
    assert.equal(f.calls.includes('send'), false);
  } finally {
    f.dispose();
  }
});

test('switching a workspace room to shared group scope drops private tools from both pickers', async () => {
  const f = await composerFixture({ draft: '/', language: 'en' });
  try {
    await f.focus();
    const old = f.option('Summarize');
    assert.ok(old);
    await f.change({ sharedGroup: true, conversation: { id: 'chat-a', isGroup: true } });
    assert.equal(f.option('Summarize'), undefined);
    assert.equal(f.option('Notion'), undefined);
    old.props.onClick();
    await f.flush();
    assert.equal(f.props.currentComposer.skillId, undefined);
    await f.type('@');
    assert.ok(f.option('Aster'));
    assert.equal(f.option('Summarize'), undefined);
    assert.equal(f.option('Notion'), undefined);
  } finally {
    f.dispose();
  }
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { personAvatarIdentity, personDisplayName } from '../../web/src/personAvatarIdentity';

test('roster names preserve case and unspaced middle dots while hiding role annotations', () => {
  assert.equal(personDisplayName('  Mei Chen · Sales '), 'Mei Chen');
  assert.equal(personDisplayName('阿·卜'), '阿·卜');
  assert.equal(personDisplayName('   '), '');
});

test('a contact keeps the same portrait across role annotations, casing and Unicode forms', () => {
  assert.deepEqual(personAvatarIdentity(' 周岚 · 销售 '), personAvatarIdentity('周岚'));
  assert.deepEqual(personAvatarIdentity('陆衡 • 交付'), personAvatarIdentity('陆衡'));
  assert.deepEqual(
    personAvatarIdentity(' E\u0301lodie   Martin ｜ Design '),
    personAvatarIdentity('élodie martin'),
  );
  assert.notDeepEqual(personAvatarIdentity('阿·卜'), personAvatarIdentity('阿'));
});

test('portraits use the full name, including names with shared initials and emoji names', () => {
  assert.notDeepEqual(personAvatarIdentity('周岚'), personAvatarIdentity('周清'));
  assert.notDeepEqual(personAvatarIdentity('Ava Moore'), personAvatarIdentity('Anna Moore'));
  assert.ok(personAvatarIdentity('🌻').portrait);
  assert.ok(personAvatarIdentity('김하늘').portrait);
  assert.equal(personAvatarIdentity('  ').portrait, null);
});

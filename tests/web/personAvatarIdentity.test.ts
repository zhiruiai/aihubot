import assert from 'node:assert/strict';
import test from 'node:test';
import { personAvatarIdentity } from '../../web/src/personAvatarIdentity';

test('personal avatars keep the full-name identity across role annotations', () => {
  assert.equal(personAvatarIdentity('周岚 · 销售').monogram, '周岚');
  assert.deepEqual(personAvatarIdentity(' 周岚 · 销售 '), personAvatarIdentity('周岚'));
  assert.deepEqual(personAvatarIdentity('陆衡 • 交付'), personAvatarIdentity('陆衡'));
  assert.equal(personAvatarIdentity('Marie Curie').monogram, 'MC');
  assert.equal(personAvatarIdentity('阿·卜').monogram, '阿卜');
});

test('personal monograms handle graphemes across scripts and blank names', () => {
  assert.deepEqual(
    personAvatarIdentity('E\u0301lodie Martin'),
    personAvatarIdentity('Élodie Martin'),
  );
  assert.equal(personAvatarIdentity('E\u0301lodie Martin').monogram, 'ÉM');
  assert.equal(personAvatarIdentity('김하늘').monogram, '김하');
  assert.equal(personAvatarIdentity('Ava').monogram, 'A');
  assert.equal(personAvatarIdentity('🙂').monogram, '');
});

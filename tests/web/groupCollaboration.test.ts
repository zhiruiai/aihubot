import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyComposer, makeSendAttempt } from '../../web/src/chatDrafts';
import { previewFilePath } from '../../web/src/filePreview';
import {
  groupInvitationPathFromLink,
  groupInvitePath,
  groupPath,
} from '../../web/src/groupCollaboration';
import { safeAccountNext } from '../../web/src/platform/platformApi';

const workspaceId = '12345678-1234-1234-1234-123456789012';
const conversationId = '87654321-4321-4321-4321-210987654321';
const userId = '12345678-1234-1234-1234-000000000000';

test('group links survive sign-in, and guest file previews are bound to the open group', () => {
  const pathname = groupPath({ workspaceId, conversationId });
  const path = `/api/workspaces/${workspaceId}/conversations/${conversationId}/files/file-1/download`;
  const identity = { workspaceId, userId, pathname };
  assert.equal(safeAccountNext(pathname), pathname);
  const invite = groupInvitePath('a'.repeat(32));
  assert.equal(safeAccountNext(invite), invite);
  assert.equal(safeAccountNext('//' + invite.slice(1)), '');
  assert.equal(safeAccountNext('/join/short'), '');
  assert.equal(previewFilePath(path, identity), path);
  assert.equal(
    previewFilePath(path, {
      ...identity,
      pathname: groupPath({ workspaceId, conversationId: userId }),
    }),
    undefined,
  );
  assert.equal(previewFilePath(path, { ...identity, userId: undefined }), undefined);
  assert.equal(
    previewFilePath(`/api/workspaces/${workspaceId}/files/file-1/download`, identity),
    undefined,
  );
});

test('opening a pasted invitation keeps its token on the current service', () => {
  const origin = 'https://workspace.example.test';
  const path = groupInvitePath('a'.repeat(41) + '_-');
  assert.equal(groupInvitationPathFromLink(` ${origin}${path} `, origin), path);
  assert.equal(groupInvitationPathFromLink(`${origin}${path}/`, origin), path);
  assert.equal(
    groupInvitationPathFromLink(`http://127.0.0.1:32190${path}`, 'http://127.0.0.1:32190'),
    path,
  );
  for (const value of [
    path,
    `//workspace.example.test${path}`,
    `http://workspace.example.test${path}`,
    `https://other.example.test${path}`,
    `https://person@workspace.example.test${path}`,
    origin + path + '?next=elsewhere',
    origin + path + '#fragment',
    origin + path + '/extra',
    origin + '/join/short',
    origin + '/invite/' + 'a'.repeat(43),
  ]) {
    assert.equal(groupInvitationPathFromLink(value, origin), undefined, value);
  }
});

test('human mentions carry identity and changing recipient or erasing the label changes the receipt', () => {
  const draft = { ...emptyComposer(), text: '@韩风，请看', peopleMentions: { [userId]: '韩风' } };
  const first = makeSendAttempt(conversationId, draft);
  assert.deepEqual(first.mentionedUserIds, [userId]);
  assert.equal(first.agentId, undefined);
  assert.equal(makeSendAttempt(conversationId, draft, first).clientId, first.clientId);
  assert.notEqual(
    makeSendAttempt(conversationId, { ...draft, peopleMentions: { [workspaceId]: '韩风' } }, first)
      .clientId,
    first.clientId,
  );
  const removed = makeSendAttempt(conversationId, { ...draft, text: '韩风，请看' }, first);
  assert.equal(removed.mentionedUserIds, undefined);
});

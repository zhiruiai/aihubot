'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const { Readable } = require('node:stream');
const { isIP } = require('node:net');
const { createMediaHandler, publicAddress } = require('../../desktop/chat-media.cjs');
const { allowedResource } = require('../../desktop/security.cjs');

const origin = 'https://workspace.example.com';
function mediaRequest(url, { kind = 'image', from = origin, headers = {}, method = 'GET' } = {}) {
  const request = new Request(
    'aihubot-media://public/' + kind + '?url=' + encodeURIComponent(url),
    { method, headers },
  );
  return Object.assign(request, { initiatorOrigin: from });
}
function reply(bytes, type, status = 200) {
  const stream = Readable.from([Buffer.from(bytes)]);
  return Object.assign(stream, {
    statusCode: status,
    headers: { 'content-type': type, 'set-cookie': 'upstream=private' },
  });
}
test('public media protocol admits only image and media elements', () => {
  const image = mediaRequest('https://cdn.example.com/view.png').url;
  for (const type of ['xhr', 'mainFrame', 'subFrame', 'script', 'media'])
    assert.equal(allowedResource(image, origin, type), false);
  assert.equal(allowedResource(image, origin, 'image'), true);
  assert.equal(allowedResource('https://cdn.example.com/view.png', origin, 'image'), false);
});
test('media requests validate the origin, public HTTPS address and media type before showing bytes', async () => {
  let fetched = 0;
  const handler = createMediaHandler(
    () => origin,
    async () => {
      fetched++;
      return reply('<html>', 'text/html');
    },
  );
  for (const url of [
    'http://media.example.com/a.png',
    'https://127.0.0.1/a',
    'https://[::1]/a',
    origin + '/api/private',
    'https://user:pass@cdn.example.com/a',
    'https://host.local/a',
    'https://media.example.com:444/a',
  ])
    assert.equal((await handler(mediaRequest(url))).status, 502);
  const url = 'https://media.example.com/a.png';
  for (const options of [{ from: 'null' }, { from: '' }, { kind: 'html' }, { method: 'POST' }])
    assert.equal((await handler(mediaRequest(url, options))).status, 403);
  assert.equal(fetched, 0);
  assert.equal((await handler(mediaRequest(url))).status, 502);
});
test('pinned media connections reject local, metadata and transition networks', () => {
  for (const address of [
    '127.0.0.1',
    '169.254.169.254',
    '192.168.1.2',
    '100.64.2.3',
    '0.0.0.0',
    '198.18.0.1',
    '::1',
    'fd12::1',
    'fe80::1',
    '::ffff:127.0.0.1',
    '2002:7f00:1::',
    '2001:db8::4',
  ])
    assert.equal(publicAddress({ address, family: isIP(address) }), false, address);
  for (const address of ['1.1.1.1', '2606:4700:4700::1111'])
    assert.equal(publicAddress({ address, family: isIP(address) }), true);
});
test('only a single byte range is forwarded; workspace and upstream credentials are withheld', async () => {
  const handler = createMediaHandler(
    () => origin,
    async (_url, options) => {
      assert.deepEqual(Object.keys(options.headers).sort(), ['Accept', 'Range']);
      assert.equal(options.headers.Range, 'bytes=0-9');
      const media = reply('0123456789', 'video/mp4', 206);
      media.headers['content-range'] = 'bytes 0-9/12';
      return media;
    },
  );
  const response = await handler(
    mediaRequest('https://cdn.example.com/clip.mp4', {
      kind: 'video',
      headers: { Range: 'bytes=0-9', Cookie: 'workspace=private', Authorization: 'Bearer private' },
    }),
  );
  assert.equal(response.status, 206);
  assert.equal(response.headers.get('set-cookie'), null);
  assert.equal(response.headers.get('content-range'), 'bytes 0-9/12');
  assert.equal(await response.text(), '0123456789');
});
test('partial media responses validate the resource size and the requested byte window', async () => {
  for (const range of [
    'bytes 0-9/400000000',
    'bytes 1-10/12',
    'bytes 0-10/12',
    'bytes 0-9/*',
    'bytes 0-9/9',
  ]) {
    const handler = createMediaHandler(
      () => origin,
      async () => {
        const media = reply('0123456789', 'video/mp4', 206);
        media.headers['content-range'] = range;
        return media;
      },
    );
    const result = await handler(
      mediaRequest('https://media.example.com/a.mp4', {
        kind: 'video',
        headers: { Range: 'bytes=0-9' },
      }),
    );
    assert.equal(result.status, 502, range);
  }
});

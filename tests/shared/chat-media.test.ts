import assert from 'node:assert/strict';
import test from 'node:test';
import { chatMediaFileKind, classifyChatMediaUrl } from '../../shared/chat-media';

const signed = 'https://cdn.example.com/watch/v1_(edit).MP4?sig=a%2Bb#t=7';
const poster = 'https://images.example.org/render?id=15';

test('media links retain the original query, fragment and suggested caption', () => {
  assert.deepEqual(classifyChatMediaUrl(signed, { label: '片段一' }), {
    kind: 'video',
    url: signed,
    label: '片段一',
  });
  assert.deepEqual(classifyChatMediaUrl(poster, { image: true, label: '封面' }), {
    kind: 'image',
    url: poster,
    label: '封面',
  });
});

test('only public HTTPS assets and extensionless explicit images can be promoted to previews', () => {
  for (const url of [
    '/api/files/example.png',
    'https://127.0.0.1/a.mp4',
    'https://[::1]/a.png',
    'https://0x7f000001/image.jpg',
    'https://example.internal/img.webp',
    'https://intranet/img.gif',
    'http://cdn.example.com/a.png',
    'https://a:b@example.org/a.png',
    'https://example.org:8123/v.mp4',
    'data:image/png;base64,AAAA',
    'https://example.org/file.svg',
    'https://example.org/page.html',
    'https://example.org\\@localhost/test.png',
  ])
    assert.equal(classifyChatMediaUrl(url, { image: true }), null, url);
  assert.equal(classifyChatMediaUrl(poster), null);
  assert.equal(
    classifyChatMediaUrl('https://example.org/%E8%99%8E%E9%B2%B8.png')?.label,
    '虎鲸.png',
  );
  assert.equal(classifyChatMediaUrl('https://example.org/photo.avif')?.kind, 'image');
  assert.equal(classifyChatMediaUrl('https://example.org/not-a-file?name=x.png'), null);
});

test('workspace media use validated filename formats and reject conflicting declared types', () => {
  assert.equal(chatMediaFileKind('教学图.PNG', 'IMAGE/PNG'), 'image');
  assert.equal(chatMediaFileKind('storyboard.gif', 'application/octet-stream'), 'image');
  assert.equal(chatMediaFileKind('legacy.webm'), 'video');
  assert.equal(chatMediaFileKind('recording.ogv', 'application/ogg'), 'video');
  assert.equal(chatMediaFileKind('clip.mp4', 'video/mp4; codecs=avc1'), 'video');
  assert.equal(chatMediaFileKind('clip.mp4', 'text/html'), null);
  assert.equal(chatMediaFileKind('poster.png', 'video/mp4'), null);
  assert.equal(chatMediaFileKind('archive.zip', 'image/png'), null);
  assert.equal(chatMediaFileKind('vector.svg', 'image/svg+xml'), null);
});

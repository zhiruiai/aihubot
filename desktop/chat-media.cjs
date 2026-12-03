'use strict';
const { lookup } = require('node:dns/promises');
const { get } = require('node:https');
const { isIP, BlockList } = require('node:net');
const { Readable } = require('node:stream');

const scheme = 'aihubot-media';
const reserved = new BlockList();
for (const [ip, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 3],
])
  reserved.addSubnet(ip, prefix);
for (const [ip, prefix] of [
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['3fff::', 20],
])
  reserved.addSubnet(ip, prefix, 'ipv6');

function publicAddress({ address, family }) {
  if (family === 4 && isIP(address) === 4) return !reserved.check(address, 'ipv4');
  return (
    family === 6 &&
    isIP(address) === 6 &&
    /^[23]/i.test(address) &&
    !reserved.check(address, 'ipv6')
  );
}
function publicUrl(raw, origin) {
  const url = new URL(raw);
  if (
    raw.length > 8192 ||
    url.protocol !== 'https:' ||
    url.port ||
    url.username ||
    url.password ||
    url.hostname.replace(/\.$/, '') === new URL(origin).hostname.replace(/\.$/, '') ||
    isIP(url.hostname) ||
    url.hostname.startsWith('[') ||
    !url.hostname.includes('.') ||
    /(?:\.|^)(?:local|localhost|internal|lan|home|onion|arpa)\.?$/i.test(url.hostname)
  )
    throw new Error('Invalid media address');
  return url;
}
const allowedTypes = {
  image: new Set([
    'image/jpeg',
    'image/png',
    'image/gif',
    'image/webp',
    'image/avif',
    'image/apng',
  ]),
  video: new Set(['video/mp4', 'video/webm', 'video/ogg']),
};
function matchesResource(value, type) {
  try {
    const url = new URL(value);
    return (
      url.protocol === scheme + ':' &&
      url.host === 'public' &&
      !url.username &&
      !url.password &&
      ((url.pathname === '/image' && type === 'image') ||
        (url.pathname === '/video' && type === 'media'))
    );
  } catch {
    return false;
  }
}
async function download(url, options, origin, remaining = 3) {
  const target = publicUrl(url, origin);
  // Use the verified DNS answers for the actual TLS socket, including on redirects.
  const addresses = await lookup(target.hostname, { all: true });
  if (!addresses.length || !addresses.every(publicAddress))
    throw new Error('Non-public media address');
  options.signal.throwIfAborted();
  const response = await new Promise((resolve, reject) => {
    get(
      target,
      {
        ...options,
        agent: false,
        lookup: (_name, { all }, callback) =>
          all
            ? callback(null, addresses)
            : callback(null, addresses[0].address, addresses[0].family),
      },
      resolve,
    ).once('error', reject);
  });
  if ([301, 302, 303, 307, 308].includes(response.statusCode)) {
    const location = response.headers.location;
    response.destroy();
    if (!remaining || !location) throw new Error('Invalid media redirect');
    return download(new URL(location, target).href, options, origin, remaining - 1);
  }
  return response;
}
function mediaLength(headers, status, requestedRange, limit) {
  const length = headers['content-length'];
  if (length !== undefined && (!/^\d+$/.test(length) || Number(length) > limit))
    throw new Error('Invalid media length');
  if (status === 200) return length === undefined ? undefined : Number(length);
  const response = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(headers['content-range'] || '');
  const request = /^bytes=(\d*)-(\d*)$/.exec(requestedRange || '');
  if (!response || !request) throw new Error('Invalid partial response');
  const [first, last, total] = response.slice(1).map(Number);
  const start = request[1] ? Number(request[1]) : Math.max(total - Number(request[2]), 0);
  const end = request[1] && request[2] ? Number(request[2]) : total - 1;
  const count = last - first + 1;
  if (
    first !== start ||
    last > end ||
    last >= total ||
    count < 1 ||
    total > limit ||
    (length !== undefined && Number(length) !== count)
  )
    throw new Error('Invalid media range');
  return count;
}
function createMediaHandler(currentOrigin, fetchMedia = download) {
  return async (request) => {
    const origin = currentOrigin();
    const source = new URL(request.url);
    const kind = source.pathname.slice(1);
    if (
      !origin ||
      request.initiatorOrigin !== origin ||
      request.method !== 'GET' ||
      !matchesResource(request.url, kind === 'image' ? 'image' : 'media')
    )
      return new Response(null, { status: 403 });
    let upstream;
    try {
      const url = publicUrl(source.searchParams.get('url') || '', origin).href;
      const headers = { Accept: [...allowedTypes[kind]].join(', ') };
      const range = request.headers.get('range');
      if (range && /^bytes=(?:\d{1,16}-\d{0,16}|-\d{1,16})$/.test(range)) headers.Range = range;
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(120000)]);
      upstream = await fetchMedia(url, { headers, signal }, origin);
      const mime = upstream.headers['content-type']?.split(';')[0].trim().toLowerCase();
      const limit = (kind === 'image' ? 16 : 256) * 1024 * 1024;
      if (![200, 206].includes(upstream.statusCode) || !allowedTypes[kind].has(mime))
        throw new Error('Invalid media response');
      const expected = mediaLength(upstream.headers, upstream.statusCode, headers.Range, limit);
      const output = new Headers({
        'Content-Type': mime,
        'Cache-Control': 'no-store',
        'Access-Control-Allow-Origin': origin,
        'Content-Security-Policy': "default-src 'none'; sandbox",
        'X-Content-Type-Options': 'nosniff',
      });
      for (const field of ['content-length', 'content-range', 'accept-ranges']) {
        if (upstream.headers[field]) output.set(field, upstream.headers[field]);
      }
      let size = 0;
      const body = Readable.toWeb(upstream).pipeThrough(
        new TransformStream({
          transform(chunk, controller) {
            size += chunk.byteLength;
            if (size > (expected ?? limit)) throw new Error('Media too large');
            controller.enqueue(chunk);
          },
          flush() {
            if (expected !== undefined && size !== expected) throw new Error('Incomplete media');
          },
        }),
        { signal },
      );
      return new Response(body, { status: upstream.statusCode, headers: output });
    } catch {
      upstream?.destroy();
      return new Response(null, { status: 502 });
    }
  };
}
module.exports = { scheme, createMediaHandler, matchesResource, publicAddress };

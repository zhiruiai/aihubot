import { publicWebUrl } from './public-web-url';

export type ChatMediaKind = 'image' | 'video';
export type ChatMediaLink = { kind: ChatMediaKind; url: string; label: string };
export const MAX_CHAT_MEDIA_LINKS = 6;

// These are the formats whose headers the workspace file preview validates.
export const imageMimeTypes: ReadonlyMap<string, string> = new Map([
  ['png', 'image/png'],
  ['jpg', 'image/jpeg'],
  ['jpeg', 'image/jpeg'],
  ['webp', 'image/webp'],
  ['gif', 'image/gif'],
]);
export const videoMimeTypes: ReadonlyMap<string, string> = new Map([
  ['mp4', 'video/mp4'],
  ['webm', 'video/webm'],
  ['ogv', 'video/ogg'],
]);

export function chatMediaFileKind(name: string, mimeType?: string | null): ChatMediaKind | null {
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase() ?? '';
  const expected = imageMimeTypes.get(ext) ?? videoMimeTypes.get(ext);
  const mime = mimeType?.split(';', 1)[0].trim().toLowerCase();
  if (
    !expected ||
    (mime &&
      mime !== 'application/octet-stream' &&
      mime !== expected &&
      !(ext === 'ogv' && mime === 'application/ogg'))
  )
    return null;
  return expected.startsWith('image/') ? 'image' : 'video';
}

export function classifyChatMediaUrl(
  href: string,
  options: { image?: boolean; label?: string } = {},
): ChatMediaLink | null {
  const url = publicWebUrl(href);
  if (!url || url.protocol !== 'https:' || url.port) return null;
  let filename = url.pathname.split('/').at(-1) || '';
  try {
    filename = decodeURIComponent(filename);
  } catch {
    // A literal percent sign is still a valid path component.
  }
  let kind = chatMediaFileKind(filename);
  if (!kind && (/\.(?:avif|apng)$/i.test(filename) || (options.image && !filename.includes('.'))))
    kind = 'image';
  if (!kind) return null;
  const label = options.label?.trim();
  return {
    kind,
    url: url.href,
    label: (label && label !== href ? label : filename || url.hostname).slice(0, 240),
  };
}

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const tones = ['slate', 'indigo', 'moss', 'plum', 'sand', 'rose'] as const;
const eastAsian = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

function avatarMonogram(name: string) {
  const words = name.match(/[\p{L}\p{N}\p{M}]+/gu) ?? [];
  const firstWord = words[0];
  if (!firstWord) return '';
  const first = graphemes.segment(firstWord).containing(0)?.segment ?? '';
  if (eastAsian.test(first)) {
    return Array.from(graphemes.segment(words.join('')), ({ segment }) => segment)
      .slice(0, 2)
      .join('');
  }
  const last = words.length > 1 ? graphemes.segment(words.at(-1)!).containing(0)?.segment : '';
  return Array.from(
    graphemes.segment((first + (last ?? '')).toUpperCase()),
    ({ segment }) => segment,
  )
    .slice(0, 2)
    .join('');
}

export function personAvatarIdentity(displayName: string) {
  // Spaced separators mark annotations. An unspaced middle dot can be part of a name.
  const name = displayName
    .normalize()
    .trim()
    .split(/\s+[·•|｜]\s+/, 1)[0]
    .trim();
  const key = name.toLowerCase().replace(/\s+/g, ' ');
  let hash = 2166136261;
  for (const character of key) hash = Math.imul(hash ^ character.codePointAt(0)!, 16777619);
  return { monogram: avatarMonogram(name), tone: tones[(hash >>> 0) % tones.length] };
}

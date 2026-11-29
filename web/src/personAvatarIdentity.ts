const tones = ['slate', 'indigo', 'moss', 'plum', 'sand', 'rose'] as const;
const portraits = ['sweep', 'crop', 'wave', 'coil'] as const;
export type PersonPortrait = (typeof portraits)[number];

export function personDisplayName(displayName: string) {
  // Spaced separators mark role annotations. An unspaced middle dot can be part of a name.
  return displayName
    .normalize()
    .trim()
    .split(/\s+[·•|｜]\s+/, 1)[0]
    .trim();
}

export function personAvatarIdentity(displayName: string) {
  const key = personDisplayName(displayName).toLowerCase().replace(/\s+/g, ' ');
  if (!key) return { tone: tones[0], portrait: null, mirrored: false };

  let hash = 2166136261;
  for (const character of key) hash = Math.imul(hash ^ character.codePointAt(0)!, 16777619);
  return {
    tone: tones[(hash >>> 0) % tones.length],
    portrait: portraits[(hash >>> 8) % portraits.length],
    mirrored: (hash & 0x10000) !== 0,
  };
}

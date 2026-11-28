/** Profile pictures: an emoji from this set, or a photo. */
export const PROFILE_EMOJIS = [
  '🧑',
  '👨',
  '👩',
  '👴',
  '👵',
  '🧓',
  '👦',
  '👧',
  '👶',
  '🧔',
  '👱',
  '🧕',
  '👨‍🦳',
  '👩‍🦳',
  '🧑‍🦱',
  '👩‍🦱',
  '😊',
  '🙂',
  '🐱',
  '🐶',
  '🌸',
  '🌻',
  '⭐',
  '🍀',
] as const;

export const DEFAULT_EMOJI = '🧑';

export type Avatar = { kind: 'emoji'; emoji: string } | { kind: 'photo'; fileName: string };

/**
 * What a profile shows on this phone. This phone's own choice wins; otherwise the picture the
 * profile arrived with (a photo, then an emoji); otherwise the default.
 */
export function resolveAvatar(p: {
  localPhoto?: string | null;
  localEmoji?: string | null;
  sharedPhoto?: string | null;
  emoji?: string | null;
}): Avatar {
  if (p.localPhoto) return { kind: 'photo', fileName: p.localPhoto };
  if (p.localEmoji) return { kind: 'emoji', emoji: p.localEmoji };
  if (p.sharedPhoto) return { kind: 'photo', fileName: p.sharedPhoto };
  return { kind: 'emoji', emoji: p.emoji || DEFAULT_EMOJI };
}

/** The first emoji in the set that no other profile uses yet. */
export function nextEmoji(used: readonly string[]): string {
  return PROFILE_EMOJIS.find((e) => !used.includes(e)) ?? DEFAULT_EMOJI;
}

import { DEFAULT_EMOJI, nextEmoji, PROFILE_EMOJIS, resolveAvatar } from './avatars';
import { evenlySpacedTimes } from './dose';

describe('profile pictures', () => {
  it("prefers this phone's choice, then what the profile arrived with", () => {
    expect(
      resolveAvatar({ localPhoto: 'a.jpg', localEmoji: '👴', sharedPhoto: 'b.jpg', emoji: '👨' }),
    ).toEqual({
      kind: 'photo',
      fileName: 'a.jpg',
    });
    expect(resolveAvatar({ localEmoji: '👴', sharedPhoto: 'b.jpg', emoji: '👨' })).toEqual({
      kind: 'emoji',
      emoji: '👴',
    });
    expect(resolveAvatar({ sharedPhoto: 'b.jpg', emoji: '👨' })).toEqual({
      kind: 'photo',
      fileName: 'b.jpg',
    });
    expect(resolveAvatar({ emoji: '👨' })).toEqual({ kind: 'emoji', emoji: '👨' });
    expect(resolveAvatar({})).toEqual({ kind: 'emoji', emoji: DEFAULT_EMOJI });
  });

  it('gives a new profile an emoji nobody uses yet', () => {
    expect(nextEmoji([])).toBe(PROFILE_EMOJIS[0]);
    expect(nextEmoji([PROFILE_EMOJIS[0], PROFILE_EMOJIS[1]])).toBe(PROFILE_EMOJIS[2]);
    expect(nextEmoji([...PROFILE_EMOJIS])).toBe(DEFAULT_EMOJI);
  });
});

describe('times a day', () => {
  it('spaces doses evenly from the first time, past midnight', () => {
    expect(evenlySpacedTimes(4, 10 * 60)).toEqual([600, 960, 1320, 240]);
    expect(evenlySpacedTimes(3, 8 * 60)).toEqual([480, 960, 0]);
  });

  it('rounds odd spacings to 5 minutes and keeps the count in range', () => {
    // every 4 h 48 min
    expect(evenlySpacedTimes(5, 6 * 60)).toEqual([360, 650, 935, 1225, 70]);
    expect(evenlySpacedTimes(1, 0)).toHaveLength(2);
    expect(evenlySpacedTimes(30, 0)).toHaveLength(12);
  });
});

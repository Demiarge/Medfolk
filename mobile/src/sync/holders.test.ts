import {
  findHolders,
  myRequests,
  nextOwnRow,
  parseLinks,
  phonesToAsk,
  requestsForMe,
  type HolderRow,
  type RemovalRequest,
} from './holders';

const row = (deviceId: string, links: string[], syncedOn: string | null = null): HolderRow => ({
  deviceId,
  deviceName: `${deviceId} phone`,
  links,
  syncedOn,
});

const summary = (holders: ReturnType<typeof findHolders>) =>
  holders.map((h) => `${h.deviceId}:${h.distance}:${h.through.join('+')}:${h.askable.join('+')}`);

describe('findHolders', () => {
  it('lists direct phones, then phones further away with who they get it through', () => {
    // A (me) - B - C - D, and C - E
    const rows = [
      row('A', ['B']),
      row('B', ['A', 'C']),
      row('C', ['B', 'D', 'E']),
      row('D', ['C'], '2026-12-07'),
      row('E', ['C']),
    ];
    const holders = findHolders('A', ['B'], new Map([['B', 'Mother']]), rows);
    expect(summary(holders)).toEqual(['B:1::', 'C:2:B:B', 'D:3:C:C', 'E:3:C:C']);
    expect(holders[0]).toMatchObject({ name: 'Mother', direct: true });
    expect(holders[2]).toMatchObject({ name: 'D phone', direct: false, syncedOn: '2026-12-07' });
  });

  it('a direct phone without a row yet still shows, with its paired name', () => {
    expect(findHolders('A', ['B'], new Map([['B', 'Mother']]), [])).toEqual([
      {
        deviceId: 'B',
        name: 'Mother',
        direct: true,
        distance: 1,
        through: [],
        askable: [],
        syncedOn: null,
      },
    ]);
  });

  it('needs both rows to list each other, so an ended share drops the phone', () => {
    // B stopped sharing with C; C's own row (stale, can't sync any more) still lists B.
    const rows = [row('B', ['A']), row('C', ['B'])];
    expect(summary(findHolders('A', ['B'], new Map(), rows))).toEqual(['B:1::']);
  });

  it('ignores rows that list this phone when it does not share with them', () => {
    const rows = [row('B', ['A'])];
    expect(findHolders('A', [], new Map(), rows)).toEqual([]);
  });

  it('asks only phones a request can reach without passing the target', () => {
    // A - B - X - Y, and B - Y: X is reached through B, Y through B too.
    const rows = [row('B', ['A', 'X', 'Y']), row('X', ['B', 'Y']), row('Y', ['X', 'B'])];
    const holders = findHolders('A', ['B'], new Map(), rows);
    const x = holders.find((h) => h.deviceId === 'X')!;
    expect(x.through).toEqual(['B']);
    expect(x.askable.sort()).toEqual(['B', 'Y']);
    // A - B - X - Z: Z is only behind X, so a request about X can't reach it.
    const chain = [row('B', ['A', 'X']), row('X', ['B', 'Z']), row('Z', ['X'])];
    const behind = findHolders('A', ['B'], new Map(), chain).find((h) => h.deviceId === 'X')!;
    expect(behind.askable).toEqual(['B']);
  });

  it('sorts by distance, then name, and leaves this phone out', () => {
    const rows = [row('A', ['C', 'B']), row('C', ['A']), row('B', ['A'])];
    expect(findHolders('A', ['C', 'B'], new Map(), rows).map((h) => h.deviceId)).toEqual([
      'B',
      'C',
    ]);
  });
});

describe('nextOwnRow', () => {
  const current = {
    deviceName: 'Pixel',
    links: ['B', 'C'],
    syncedOn: '2026-12-07',
    deleted: false,
  };

  it('writes nothing when nothing changed', () => {
    expect(nextOwnRow(current, 'Pixel', ['C', 'B'], '2026-12-07')).toBeNull();
    expect(nextOwnRow(current, 'Pixel', ['B', 'C'], '2026-12-01')).toBeNull();
  });

  it('changes at most once a day for syncs', () => {
    expect(nextOwnRow(current, 'Pixel', ['B', 'C'], '2026-12-08')).toEqual({
      deviceName: 'Pixel',
      links: ['B', 'C'],
      syncedOn: '2026-12-08',
    });
  });

  it('writes when the links change, sorted and without duplicates', () => {
    expect(nextOwnRow(current, 'Pixel', ['D', 'B', 'D'], null)?.links).toEqual(['B', 'D']);
    expect(nextOwnRow(current, 'Pixel', [], null)).toMatchObject({ links: [] });
  });

  it('skips profiles shared with nobody that have no row yet', () => {
    expect(nextOwnRow(undefined, 'Pixel', [], null)).toBeNull();
    expect(nextOwnRow({ ...current, deleted: true }, 'Pixel', [], null)).toBeNull();
    expect(nextOwnRow(undefined, 'Pixel', ['B'], null)).toEqual({
      deviceName: 'Pixel',
      links: ['B'],
      syncedOn: null,
    });
  });

  it('brings back a row removed on this phone once the profile is shared again', () => {
    expect(nextOwnRow({ ...current, deleted: true }, 'Pixel', ['B', 'C'], null)).not.toBeNull();
  });
});

describe('parseLinks', () => {
  it('reads a JSON list of ids and drops anything else', () => {
    expect(parseLinks('["A",1,"B"]')).toEqual(['A', 'B']);
    expect(parseLinks('nope')).toEqual([]);
    expect(parseLinks('{}')).toEqual([]);
  });
});

describe('removal requests', () => {
  const request = (over: Partial<RemovalRequest>): RemovalRequest => ({
    id: 'r1',
    profileId: 'p1',
    targetId: 'X',
    askedId: 'B',
    byId: 'A',
    byName: 'A phone',
    answer: null,
    createdAt: 1,
    ...over,
  });
  const holder = {
    deviceId: 'X',
    name: 'X',
    direct: false,
    distance: 2,
    through: ['B'],
    askable: ['B', 'C'],
    syncedOn: null,
  };

  it('asks each reachable partner once while a request is waiting', () => {
    expect(phonesToAsk('A', 'p1', holder, [])).toEqual(['B', 'C']);
    expect(phonesToAsk('A', 'p1', holder, [request({})])).toEqual(['C']);
    expect(phonesToAsk('A', 'p1', holder, [request({ answer: 'kept' })])).toEqual(['B', 'C']);
    expect(phonesToAsk('A', 'p2', holder, [request({})])).toEqual(['B', 'C']);
    expect(phonesToAsk('A', 'p1', { ...holder, direct: true }, [])).toEqual([]);
  });

  it('shows my latest request to each asked phone', () => {
    const states = myRequests('A', 'p1', 'X', [
      request({ id: 'r1', answer: 'kept', createdAt: 1 }),
      request({ id: 'r2', createdAt: 5 }),
      request({ id: 'r3', askedId: 'C', answer: 'removed', createdAt: 3 }),
      request({ id: 'r4', byId: 'Z', createdAt: 9 }),
    ]);
    expect(states).toEqual([
      { askedId: 'C', answer: 'removed', at: 3 },
      { askedId: 'B', answer: null, at: 5 },
    ]);
  });

  it('prompts the asked phone, and settles requests it no longer has to answer', () => {
    const requests = [
      request({ id: 'r1', createdAt: 2 }),
      request({ id: 'r2', targetId: 'Y', createdAt: 1 }),
      request({ id: 'r3', askedId: 'C' }),
      request({ id: 'r4', answer: 'kept' }),
    ];
    const sharing = (profileId: string, peerId: string) => profileId === 'p1' && peerId === 'X';
    const { prompt, settled } = requestsForMe('B', requests, sharing);
    expect(prompt?.id).toBe('r1');
    expect(settled.map((r) => r.id)).toEqual(['r2']);
  });
});

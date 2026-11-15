import { missedToAlert, parseSent, pruneSent } from './alerts';

const H = 60 * 60 * 1000;
const now = 100 * H;

describe('missed-dose alerts', () => {
  const doses = [
    { id: 'a', at: now - 3 * H, state: 'missed' },
    { id: 'b', at: now - 3 * H, state: 'taken' },
    { id: 'c', at: now - 30 * H, state: 'missed' }, // outside the window
    { id: 'd', at: now - 5 * H, state: 'missed' }, // already sent
    { id: 'e', at: now - H, state: 'due' },
  ];

  it('picks new misses inside the window only', () => {
    const out = missedToAlert(doses, [{ id: 'd', at: now - 5 * H }], now, 12 * H);
    expect(out.map((d) => d.id)).toEqual(['a']);
  });

  it('prunes old records and survives bad stored data', () => {
    expect(
      pruneSent(
        [
          { id: 'x', at: now - 20 * H },
          { id: 'y', at: now - H },
        ],
        now,
        12 * H,
      ),
    ).toEqual([{ id: 'y', at: now - H }]);
    expect(parseSent('nope')).toEqual([]);
    expect(parseSent('[{"id":"a","at":1},{"id":2}]')).toEqual([{ id: 'a', at: 1 }]);
    expect(parseSent(undefined)).toEqual([]);
  });
});

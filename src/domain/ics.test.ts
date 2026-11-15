import { buildIcs } from './ics';

describe('ics export', () => {
  const ics = buildIcs(
    [
      { uid: 'a@medfolk', title: 'Last day of Napa, 500 mg (Abbu)', date: '2026-11-30' },
      {
        uid: 'b@medfolk',
        title: 'Dr. Rahman visit',
        description: 'Bring reports;\nfasting',
        start: Date.UTC(2026, 11, 2, 4, 0),
        durationMinutes: 30,
      },
    ],
    Date.UTC(2026, 10, 22, 0, 0, 0),
    'Medfolk',
  );
  const lines = ics.split('\r\n');

  it('writes all-day and timed events with CRLF line ends', () => {
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(lines).toContain('DTSTART;VALUE=DATE:20261130');
    expect(lines).toContain('DTEND;VALUE=DATE:20261201');
    expect(lines).toContain('DTSTART:20261202T040000Z');
    expect(lines).toContain('DTEND:20261202T043000Z');
    expect(lines).toContain('DTSTAMP:20261122T000000Z');
  });

  it('escapes commas, semicolons and newlines', () => {
    expect(lines).toContain('SUMMARY:Last day of Napa\\, 500 mg (Abbu)');
    expect(lines).toContain('DESCRIPTION:Bring reports\\;\\nfasting');
  });

  it('folds long lines at 75 octets, counting multi-byte characters', () => {
    const long = buildIcs([{ uid: 'x', title: 'ঔষধ'.repeat(40), date: '2026-11-30' }], 0, 'M');
    for (const line of long.split('\r\n')) {
      expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    }
    const unfolded = long.replace(/\r\n /g, '');
    expect(unfolded).toContain(`SUMMARY:${'ঔষধ'.repeat(40)}`);
  });
});

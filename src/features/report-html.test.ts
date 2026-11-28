import { strings } from '@/strings';

import { reportHtml, type ReportData } from './report-html';

const empty: ReportData = {
  name: 'Father',
  madeOn: 'Monday, 23 November',
  prescriptions: [],
  nextRevisit: null,
  medicines: [],
  summary: { taken: 0, skipped: 0, missed: 0 },
  history: [],
};

describe('reportHtml', () => {
  it('has no emergency info', () => {
    const html = reportHtml(empty);
    for (const word of [
      strings.care.emergency,
      strings.care.bloodGroup,
      strings.care.allergies,
      strings.care.contact,
    ]) {
      expect(html).not.toContain(word);
    }
  });

  it('keeps every table exactly as wide as the paper', () => {
    const html = reportHtml({
      ...empty,
      medicines: [{ title: 'A', paused: false, times: ['x'], meal: 'm', course: 'c' }],
      history: [{ date: 'd', time: 't', medicine: 'A', state: 'taken' }],
    });
    const groups = [...html.matchAll(/<colgroup>(.*?)<\/colgroup>/g)];
    expect(groups).toHaveLength(2);
    for (const [, cols] of groups) {
      const total = [...cols!.matchAll(/width:(\d+)%/g)].reduce((n, m) => n + Number(m[1]), 0);
      expect(total).toBe(100);
    }
  });

  it('puts each time on its own line and escapes typed text', () => {
    const html = reportHtml({
      ...empty,
      prescriptions: ['<b>x</b>'],
      medicines: [
        { title: 'A & B', paused: true, times: ['08:00', '<20:00>'], meal: 'm', course: 'c' },
      ],
    });
    expect(html).toContain('08:00<br>&lt;20:00&gt;');
    expect(html).toContain('A &amp; B');
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;');
    expect(html).toContain(strings.report.paused);
  });
});

import { escapeHtml, type HistoryState } from '@/domain/report';
import { strings } from '@/strings';
import { lightColors } from '@/theme/tokens';

export type ReportData = {
  name: string;
  madeOn: string;
  prescriptions: string[];
  nextRevisit: string | null;
  medicines: { title: string; paused: boolean; times: string[]; meal: string; course: string }[];
  summary: Record<HistoryState, number>;
  history: { date: string; time: string; medicine: string; state: HistoryState }[];
};

const e = escapeHtml;

/** Column widths are percentages, so a table can never be wider than the paper. */
function table(columns: [title: string, percent: number][], rows: string): string {
  const cols = columns.map(([, percent]) => `<col style="width:${percent}%">`).join('');
  const head = columns.map(([title]) => `<th>${e(title)}</th>`).join('');
  return `<table><colgroup>${cols}</colgroup><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table>`;
}

export function reportHtml(data: ReportData): string {
  const r = strings.report;
  const c = lightColors;

  const medRows = data.medicines
    .map(
      (m) => `<tr>
        <td><b>${e(m.title)}</b>${m.paused ? `<br><i>${e(r.paused)}</i>` : ''}</td>
        <td>${m.times.map(e).join('<br>')}</td>
        <td>${e(m.meal)}</td>
        <td>${e(m.course)}</td>
      </tr>`,
    )
    .join('');

  const historyRows = data.history
    .map(
      (h) => `<tr class="${h.state}">
        <td>${e(h.date)}</td>
        <td>${e(h.time)}</td>
        <td>${e(h.medicine)}</td>
        <td>${e(strings.status[h.state])}</td>
      </tr>`,
    )
    .join('');

  // @page margins apply to every page; a body margin only to the first and last.
  return `<!doctype html>
<html><head><meta charset="utf-8">
<style>
  @page { size: A4 portrait; margin: 20mm 15mm; }
  * { box-sizing: border-box; overflow-wrap: anywhere; }
  body { font-family: sans-serif; color: ${c.onSurface}; font-size: 11pt; line-height: 1.4; margin: 0; }
  h1 { font-size: 18pt; line-height: 1.25; margin: 0 0 4pt; }
  h2 { font-size: 13pt; margin: 18pt 0 6pt; break-after: avoid; }
  p { margin: 0 0 6pt; }
  .keep { break-after: avoid; }
  .muted { color: ${c.onSurfaceVariant}; font-size: 10pt; }
  ul { margin: 0 0 6pt; padding-left: 16pt; }
  li { break-inside: avoid; }
  table { width: 100%; table-layout: fixed; border-collapse: collapse; }
  thead { display: table-header-group; }
  tr { break-inside: avoid; }
  th, td { text-align: left; vertical-align: top; padding: 4pt 8pt 4pt 0; border-bottom: 1px solid ${c.outlineVariant}; }
  th { font-size: 10pt; color: ${c.onSurfaceVariant}; border-bottom-color: ${c.outline}; }
  tr.missed td:last-child { color: ${c.error}; font-weight: bold; }
  tr.skipped td:last-child { color: ${c.onSurfaceVariant}; }
</style></head>
<body>
  <h1>${e(r.heading(data.name))}</h1>
  <div class="muted">${e(r.made(data.madeOn))}</div>

  <h2>${e(r.prescriptionsNow)}</h2>
  ${
    data.prescriptions.length
      ? `<ul>${data.prescriptions.map((p) => `<li>${e(p)}</li>`).join('')}</ul>`
      : `<p>${e(r.none)}</p>`
  }
  <p><span class="muted">${e(r.nextRevisit)}:</span> ${e(data.nextRevisit ?? r.noRevisit)}</p>

  <h2>${e(r.medicinesNow)}</h2>
  ${
    medRows
      ? table(
          [
            [r.medicine, 35],
            [r.schedule, 33],
            [r.meal, 16],
            [r.course, 16],
          ],
          medRows,
        )
      : `<p>${e(r.noMedicines)}</p>`
  }

  <h2>${e(r.last30)}</h2>
  <p class="keep">${e(r.summary(data.summary.taken, data.summary.skipped, data.summary.missed))}</p>
  ${
    historyRows
      ? table(
          [
            [r.date, 18],
            [r.time, 14],
            [r.medicine, 50],
            [r.status, 18],
          ],
          historyRows,
        )
      : `<p>${e(r.noDoses)}</p>`
  }
</body></html>`;
}

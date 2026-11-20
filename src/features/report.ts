import { File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';

import { DAY_SLOTS, type DaySlot } from '@/domain/constants';
import { isCourseFinished, courseEndDate } from '@/domain/course';
import { addDays, todayLocal } from '@/domain/dates';
import { doseHistory, escapeHtml, historySummary } from '@/domain/report';
import { slotMinute } from '@/domain/schedule';
import { read } from '@/db/queries';
import { readCare } from '@/db/repos/care';
import {
  doseText,
  formatLongDate,
  formatMinute,
  formatShortDate,
  medicineTitle,
  phoneUses24h,
} from '@/format';
import { useSettingsStore } from '@/state/settings-store';
import { strings } from '@/strings';
import { lightTheme } from '@/theme';

const HOUR = 60 * 60 * 1000;
const DAYS = 30;

const e = escapeHtml;

/** Builds the report for one profile, writes a PDF and opens the share sheet. */
export async function shareDoctorReport(profileId: string): Promise<void> {
  const profile = read.profiles().find((p) => p.id === profileId);
  if (!profile) return;
  const html = buildReportHtml(profileId);
  const { uri } = await Print.printToFileAsync({ html });
  const today = todayLocal();
  const safeName = profile.name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'profile';
  const target = new File(Paths.cache, `Medfolk report - ${safeName} - ${today}.pdf`);
  if (target.exists) target.delete();
  new File(uri).moveSync(target);
  await Sharing.shareAsync(target.uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf' });
}

export function buildReportHtml(profileId: string, now = Date.now()): string {
  const r = strings.report;
  const h24 = phoneUses24h();
  const today = todayLocal(now);
  const profile = read.profiles().find((p) => p.id === profileId)!;
  const slotTimes = read.slotTimes();
  const allSlots = read.slots();
  const meds = read
    .medicines()
    .filter((m) => m.profileId === profileId)
    .filter((m) => !isCourseFinished({ startDate: m.courseStartDate, days: m.courseDays }, today));
  const emergency = readCare.emergency(profileId);
  const doctorById = new Map(readCare.doctors(profileId).map((d) => [d.id, d]));
  const clinicById = new Map(readCare.clinics(profileId).map((c) => [c.id, c]));
  const activePrescriptions = readCare
    .prescriptions(profileId)
    .filter((p) => p.status === 'active');
  const nextRevisit = readCare
    .appointments(profileId)
    .filter((a) => a.kind === 'revisit' && a.doneAt == null && a.visitDate >= today)
    .sort((a, b) => a.visitDate.localeCompare(b.visitDate))[0];
  const missedAfter = useSettingsStore.getState().settings.missedThresholdHours * HOUR;

  const from = addDays(today, -(DAYS - 1));
  const logs = new Map(read.logsBetween(from, today).map((l) => [l.id, l]));
  const history = doseHistory({
    medicines: read.medicines().filter((m) => m.profileId === profileId),
    slots: allSlots,
    slotTimes,
    logs,
    from,
    to: today,
    now,
    missedAfterMs: missedAfter,
  }).reverse();
  const summary = historySummary(history);
  const medById = new Map(read.medicines().map((m) => [m.id, m]));

  const scheduleText = (medId: string, type: (typeof meds)[number]) => {
    if (type.asNeeded) return r.asNeeded;
    return allSlots
      .filter((s) => s.medicineId === medId && s.amount > 0)
      .map((s) => {
        const fixed = (DAY_SLOTS as readonly string[]).includes(s.slot)
          ? (s.slot as DaySlot)
          : null;
        const minute = fixed ? slotMinute(slotTimes, profileId, fixed) : (s.minuteOfDay ?? 0);
        return { s, fixed, minute };
      })
      .sort((a, b) => a.minute - b.minute)
      .map(({ s, fixed, minute }) => {
        const label = fixed
          ? `${strings.slots[fixed]} ${formatMinute(minute, h24)}`
          : formatMinute(minute, h24);
        return `${label}: ${doseText(type.type, type.doseUnit, s.amount)}`;
      })
      .join('<br>');
  };

  const medRows = meds
    .map((m) => {
      const end = courseEndDate({ startDate: m.courseStartDate, days: m.courseDays });
      const course = end ? r.courseUntil(formatShortDate(end)) : r.ongoing;
      return `<tr>
        <td><b>${e(medicineTitle(m))}</b>${m.pausedAt != null ? `<br><i>${e(r.paused)}</i>` : ''}</td>
        <td>${scheduleText(m.id, m)}</td>
        <td>${e(strings.meal[m.mealTiming])}</td>
        <td>${e(course)}</td>
      </tr>`;
    })
    .join('');

  const historyRows = history
    .map((h) => {
      const m = medById.get(h.medicineId);
      return `<tr class="${h.state}">
        <td>${e(formatShortDate(h.date))}</td>
        <td>${e(formatMinute(h.minuteOfDay, h24))}</td>
        <td>${e(m ? `${medicineTitle(m)} · ${doseText(m.type, m.doseUnit, h.amount)}` : '')}</td>
        <td>${e(strings.status[h.state])}</td>
      </tr>`;
    })
    .join('');

  const c = lightTheme.colors;
  return `<!doctype html>
<html><head><meta charset="utf-8">
<style>
  body { font-family: sans-serif; color: ${c.onSurface}; font-size: 13pt; margin: 24px; }
  h1 { font-size: 20pt; margin: 0 0 4px; }
  h2 { font-size: 15pt; margin: 24px 0 8px; }
  .muted { color: ${c.onSurfaceVariant}; font-size: 11pt; }
  table { width: 100%; border-collapse: collapse; }
  th, td { text-align: left; vertical-align: top; padding: 6px 8px; border-bottom: 1px solid ${c.outlineVariant}; }
  th { font-size: 11pt; color: ${c.onSurfaceVariant}; }
  tr.missed td:last-child { color: ${c.error}; font-weight: bold; }
  tr.skipped td:last-child { color: ${c.onSurfaceVariant}; }
  dl { display: grid; grid-template-columns: max-content 1fr; gap: 4px 16px; margin: 0; }
  dt { color: ${c.onSurfaceVariant}; }
  dd { margin: 0; }
</style></head>
<body>
  <h1>${e(r.heading(profile.name))}</h1>
  <div class="muted">${e(r.made(formatLongDate(today)))}</div>

  <h2>${e(strings.care.emergency)}</h2>
  <dl>
    <dt>${e(r.bloodGroup)}</dt><dd>${e(emergency?.bloodGroup ?? r.none)}</dd>
    <dt>${e(r.allergies)}</dt><dd>${e(emergency?.allergies ?? r.none)}</dd>
  </dl>

  <h2>${e(r.prescriptionsNow)}</h2>
  ${
    activePrescriptions.length
      ? `<ul>${activePrescriptions
          .map(
            (p) =>
              `<li>${e(
                r.prescriptionLine(
                  p.title,
                  doctorById.get(p.doctorId ?? '')?.name ?? null,
                  clinicById.get(p.clinicId ?? '')?.name ?? null,
                  formatShortDate(p.issuedOn),
                ),
              )}</li>`,
          )
          .join('')}</ul>`
      : `<p>${e(r.none)}</p>`
  }
  <dl>
    <dt>${e(r.nextRevisit)}</dt>
    <dd>${e(
      nextRevisit
        ? [
            formatLongDate(nextRevisit.visitDate),
            nextRevisit.visitMinute != null ? formatMinute(nextRevisit.visitMinute, h24) : null,
            doctorById.get(nextRevisit.doctorId ?? '')?.name,
            clinicById.get(nextRevisit.clinicId ?? '')?.name,
          ]
            .filter(Boolean)
            .join(' · ')
        : r.noRevisit,
    )}</dd>
  </dl>

  <h2>${e(r.medicinesNow)}</h2>
  ${
    medRows
      ? `<table><tr><th>${e(r.medicine)}</th><th>${e(r.schedule)}</th><th>${e(r.meal)}</th><th>${e(r.course)}</th></tr>${medRows}</table>`
      : `<p>${e(r.noMedicines)}</p>`
  }

  <h2>${e(r.last30)}</h2>
  <p>${e(r.summary(summary.taken, summary.skipped, summary.missed))}</p>
  ${
    historyRows
      ? `<table><tr><th>${e(r.date)}</th><th>${e(r.time)}</th><th>${e(r.medicine)}</th><th>${e(r.status)}</th></tr>${historyRows}</table>`
      : `<p>${e(r.noDoses)}</p>`
  }
</body></html>`;
}

import { File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';

import { DAY_SLOTS, type DaySlot } from '@/domain/constants';
import { isCourseFinished, courseEndDate } from '@/domain/course';
import { addDays, todayLocal } from '@/domain/dates';
import { doseHistory, historySummary } from '@/domain/report';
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
import { A4_POINTS } from '@/theme';

import { reportHtml } from './report-html';

const HOUR = 60 * 60 * 1000;
const DAYS = 30;

/** Writes the report PDF to the cache; returns its uri and a title for the viewer. */
export async function makeDoctorReport(
  profileId: string,
): Promise<{ uri: string; title: string } | null> {
  const profile = read.profiles().find((p) => p.id === profileId);
  if (!profile) return null;
  const html = buildReportHtml(profileId);
  const { uri } = await Print.printToFileAsync({ html, ...A4_POINTS });
  const today = todayLocal();
  const safeName = profile.name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'profile';
  const title = `Medfolk report - ${safeName} - ${today}`;
  const target = new File(Paths.cache, `${title}.pdf`);
  if (target.exists) target.delete();
  new File(uri).moveSync(target);
  return { uri: target.uri, title };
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
  const medById = new Map(read.medicines().map((m) => [m.id, m]));

  const scheduleTimes = (medId: string, type: (typeof meds)[number]) => {
    if (type.asNeeded) return [r.asNeeded];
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
      });
  };

  return reportHtml({
    name: profile.name,
    madeOn: formatLongDate(today),
    prescriptions: activePrescriptions.map((p) =>
      r.prescriptionLine(
        p.title,
        doctorById.get(p.doctorId ?? '')?.name ?? null,
        clinicById.get(p.clinicId ?? '')?.name ?? null,
        formatShortDate(p.issuedOn),
      ),
    ),
    nextRevisit: nextRevisit
      ? [
          formatLongDate(nextRevisit.visitDate),
          nextRevisit.visitMinute != null ? formatMinute(nextRevisit.visitMinute, h24) : null,
          doctorById.get(nextRevisit.doctorId ?? '')?.name,
          clinicById.get(nextRevisit.clinicId ?? '')?.name,
        ]
          .filter(Boolean)
          .join(' · ')
      : null,
    medicines: meds.map((m) => {
      const end = courseEndDate({ startDate: m.courseStartDate, days: m.courseDays });
      return {
        title: medicineTitle(m),
        paused: m.pausedAt != null,
        times: scheduleTimes(m.id, m),
        meal: strings.meal[m.mealTiming],
        course: end ? r.courseUntil(formatShortDate(end)) : r.ongoing,
      };
    }),
    summary: historySummary(history),
    history: history.map((h) => {
      const m = medById.get(h.medicineId);
      return {
        date: formatShortDate(h.date),
        time: formatMinute(h.minuteOfDay, h24),
        medicine: m ? `${medicineTitle(m)} · ${doseText(m.type, m.doseUnit, h.amount)}` : '',
        state: h.state,
      };
    }),
  });
}

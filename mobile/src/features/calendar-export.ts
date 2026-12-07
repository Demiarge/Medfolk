import * as Calendar from 'expo-calendar';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Linking } from 'react-native';

import { daysLeftByMedicine, medicineEvents } from '@/domain/calendar';
import { addDays, todayLocal } from '@/domain/dates';
import { buildIcs, type IcsEvent } from '@/domain/ics';
import { calendarAlarmMinutes } from '@/domain/visits';
import { read, readStockTotals } from '@/db/queries';
import { readCare } from '@/db/repos/care';
import { setDevicePref } from '@/db/repos/profiles';
import { medicineTitle } from '@/format';
import { showSnackbar } from '@/state/ui-store';
import { strings } from '@/strings';
import { lightTheme } from '@/theme';

const HORIZON_DAYS = 90;

const utcMidnight = (date: string) =>
  Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)));
const VISIT_MINUTES = 30;

/**
 * Course ends, refill dates and visits for these profiles over the next 90 days. Visits carry
 * alerts when `withAlerts` says so for their profile.
 */
export function exportableEvents(
  profileIds: ReadonlySet<string>,
  now = Date.now(),
  withAlerts: (profileId: string) => boolean = () => true,
): IcsEvent[] {
  const today = todayLocal(now);
  const to = addDays(today, HORIZON_DAYS);
  const profiles = new Map(read.profiles().map((p) => [p.id, p]));
  const meds = read.medicines().filter((m) => profileIds.has(m.profileId));
  const medById = new Map(meds.map((m) => [m.id, m]));
  const left = daysLeftByMedicine(meds, read.slots(), readStockTotals());
  const out: IcsEvent[] = [];
  for (const ev of medicineEvents(meds, left, today, today, to)) {
    if (ev.kind === 'appointment') continue;
    const med = medById.get(ev.medicineId);
    const who = profiles.get(ev.profileId)?.name ?? '';
    if (!med) continue;
    const title =
      ev.kind === 'courseEnd'
        ? strings.calendarExport.courseEnd(medicineTitle(med), who)
        : strings.calendarExport.refill(medicineTitle(med), who);
    out.push({ uid: `${ev.kind}-${ev.medicineId}@medfolk`, title, date: ev.date });
  }
  const doctors = new Map(readCare.doctors().map((d) => [d.id, d]));
  for (const a of readCare.appointments()) {
    if (!profileIds.has(a.profileId) || a.doneAt != null || !a.visitDate) continue;
    if (a.visitDate < today || a.visitDate > to) continue;
    const who = profiles.get(a.profileId)?.name ?? '';
    const doctor = a.doctorId ? doctors.get(a.doctorId)?.name : undefined;
    const base = {
      uid: `visit-${a.id}@medfolk`,
      title: strings.calendarExport.visit(doctor ?? strings.visits.kinds[a.kind], who),
      description: a.notes ?? undefined,
      alarms: withAlerts(a.profileId) ? calendarAlarmMinutes(a) : [],
    };
    // A visit with no fixed time is an all-day event.
    out.push(
      a.visitMinute == null
        ? { ...base, date: a.visitDate }
        : { ...base, start: a.startsAt, durationMinutes: VISIT_MINUTES },
    );
  }
  return out;
}

function exportProfiles(): Set<string> {
  return new Set(
    read
      .devicePrefs()
      .filter((p) => p.calendarExport)
      .map((p) => p.profileId),
  );
}

async function findCalendars() {
  const all = await Calendar.getCalendars(Calendar.EntityTypes.EVENT);
  // Only local calendars: a synced account calendar with the same title isn't ours.
  return all.filter(
    (c) =>
      c.title === strings.calendarExport.calendarName &&
      (c.source == null || c.source.isLocalAccount !== false),
  );
}

let running: Promise<void> | null = null;
let again = false;

/**
 * Rebuilds the "Medfolk" calendar on the phone from scratch. Only touches the calendar it
 * created; never asks for permission (the switch does that).
 */
export function refreshCalendarExport(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    try {
      do {
        again = false;
        await rebuild();
      } while (again);
    } catch {
      // Calendar provider errors shouldn't break the app; the next refresh tries again.
    } finally {
      running = null;
    }
  })();
  return running;
}

async function rebuild() {
  const ids = exportProfiles();
  const permission = await Calendar.getCalendarPermissions();
  if (!permission.granted) return;
  for (const c of await findCalendars()) await c.delete();
  if (ids.size === 0) return;
  const alerts = new Set(
    read
      .devicePrefs()
      .filter((p) => p.calendarAlerts)
      .map((p) => p.profileId),
  );
  const events = exportableEvents(ids, Date.now(), (id) => alerts.has(id));
  if (!events.length) return;
  const calendar = await Calendar.createCalendar({
    title: strings.calendarExport.calendarName,
    name: 'medfolk',
    color: lightTheme.colors.primary,
    entityType: Calendar.EntityTypes.EVENT,
    source: { isLocalAccount: true, name: 'Medfolk', type: Calendar.SourceType.LOCAL },
    ownerAccount: 'Medfolk',
    accessLevel: Calendar.CalendarAccessLevel.OWNER,
  });
  for (const e of events) {
    if ('date' in e) {
      // Android stores all-day events as UTC midnight; local midnight would land a day early
      // east of UTC.
      await calendar.createEvent({
        title: e.title,
        startDate: new Date(utcMidnight(e.date)),
        endDate: new Date(utcMidnight(addDays(e.date, 1))),
        allDay: true,
        timeZone: 'UTC',
        alarms: (e.alarms ?? []).map((m) => ({ relativeOffset: -m })),
      });
    } else {
      await calendar.createEvent({
        title: e.title,
        notes: e.description,
        startDate: new Date(e.start),
        endDate: new Date(e.start + e.durationMinutes * 60_000),
        alarms: (e.alarms ?? []).map((m) => ({ relativeOffset: -m })),
      });
    }
  }
}

export async function toggleCalendarExport(profileId: string, on: boolean) {
  if (on) {
    const permission = await Calendar.requestCalendarPermissions();
    if (!permission.granted) {
      showSnackbar(strings.calendarExport.denied, {
        label: strings.common.openSettings,
        onPress: () => void Linking.openSettings(),
      });
      return;
    }
  }
  setDevicePref(profileId, 'calendarExport', on);
  await refreshCalendarExport();
}

/** .ics for all profiles (or one), shared as a file. */
export async function shareIcs(profileId?: string): Promise<'shared' | 'empty'> {
  const ids = new Set(profileId ? [profileId] : read.profiles().map((p) => p.id));
  const events = exportableEvents(ids);
  if (!events.length) return 'empty';
  const file = new File(Paths.cache, `medfolk-${todayLocal()}.ics`);
  if (file.exists) file.delete();
  file.writeSync(buildIcs(events, Date.now(), strings.calendarExport.calendarName));
  await Sharing.shareAsync(file.uri, { mimeType: 'text/calendar', UTI: 'public.calendar-event' });
  return 'shared';
}

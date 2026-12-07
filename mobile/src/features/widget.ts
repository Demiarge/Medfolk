import { Appearance } from 'react-native';

import { addDays, todayLocal } from '@/domain/dates';
import { dosesForDate, doseState } from '@/domain/schedule';
import { read } from '@/db/queries';
import { loadSettings } from '@/db/settings';
import { doseText, formatMinute, medicineTitle, phoneUses24h } from '@/format';
import { Net } from '@/sync/net';
import { strings } from '@/strings';
import { darkTheme, lightTheme } from '@/theme';

const HOUR = 60 * 60 * 1000;
// Enough for the widget to keep moving on for a day without the app opening.
const MAX_DOSES = 24;

export type WidgetDose = {
  at: number;
  until: number;
  title: string;
  dueTitle: string;
  detail: string;
};

/**
 * Writes the next doses (today and tomorrow, not yet marked) for the chosen profile into the
 * widget snapshot. Safe to call from the background task: reads settings from the database.
 */
export async function refreshWidget(now = Date.now()): Promise<void> {
  let widgets = 0;
  try {
    widgets = Net.widgetCount();
  } catch {
    return;
  }
  if (widgets === 0) return;

  const settings = await loadSettings();
  const h24 = phoneUses24h();
  const profiles = read.profiles();
  const chosen = profiles.find((p) => p.id === settings.widgetProfile) ?? null;
  const visible = chosen ? [chosen] : profiles;
  const ids = new Set(visible.map((p) => p.id));
  const names = new Map(profiles.map((p) => [p.id, p.name]));
  const medicines = read.medicines().filter((m) => ids.has(m.profileId));
  const medById = new Map(medicines.map((m) => [m.id, m]));
  const slots = read.slots();
  const slotTimes = read.slotTimes();
  const missedAfter = settings.missedThresholdHours * HOUR;
  const today = todayLocal(now);

  const doses: WidgetDose[] = [];
  for (const date of [today, addDays(today, 1)]) {
    const logs = new Map(read.logsOn(date).map((l) => [l.id, l]));
    for (const d of dosesForDate(date, medicines, slots, slotTimes)) {
      const state = doseState(d.at, logs.get(d.id), now, missedAfter);
      if (state !== 'upcoming' && state !== 'due') continue;
      const med = medById.get(d.medicineId);
      if (!med) continue;
      const time = formatMinute(d.minuteOfDay, h24);
      const name = medicineTitle(med);
      doses.push({
        at: d.at,
        until: d.at + missedAfter,
        title: `${date === today ? time : `${strings.common.tomorrow} ${time}`} · ${name}`,
        dueTitle: `${strings.widget.due(time)} · ${name}`,
        detail: [
          doseText(med.type, med.doseUnit, d.amount),
          strings.meal[med.mealTiming],
          chosen ? null : names.get(d.profileId),
        ]
          .filter(Boolean)
          .join(' · '),
      });
    }
  }
  doses.sort((a, b) => a.at - b.at);

  const dark =
    settings.appearance === 'dark' ||
    (settings.appearance === 'system' && Appearance.getColorScheme() === 'dark');
  const c = (dark ? darkTheme : lightTheme).colors;
  Net.updateWidget(
    JSON.stringify({
      title: chosen ? strings.widget.title(chosen.name) : strings.widget.titleAll,
      empty: strings.widget.empty,
      link: 'medfolk://',
      colors: {
        background: c.surfaceRaised,
        text: c.onSurface,
        muted: c.onSurfaceVariant,
        accent: c.warning,
      },
      doses: doses.slice(0, MAX_DOSES),
    }),
  );
}

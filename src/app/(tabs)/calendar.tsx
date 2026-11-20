import { format } from 'date-fns';
import { useCalendars } from 'expo-localization';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import { AppIcon } from '@/components/AppIcon';
import { AppText } from '@/components/AppText';
import { Avatar } from '@/components/Avatar';
import { ChipRow, FilterChip } from '@/components/Chips';
import { EmptyState } from '@/components/EmptyState';
import { IconButton } from '@/components/IconButton';
import { ListRow } from '@/components/ListRow';
import { setProfileFilter, useProfileFilter } from '@/components/ProfileSwitcher';
import { Screen } from '@/components/Screen';
import { StatusChip, type ChipKind } from '@/components/StatusChip';
import {
  dayStatus,
  daysLeftByMedicine,
  firstOfMonth,
  lastOfMonth,
  medicineEvents,
  monthGrid,
  monthOf,
  shiftMonth,
  visibleDots,
  weekdayOrder,
  type CalendarEvent,
  type DayStatus,
  type YearMonth,
} from '@/domain/calendar';
import { addDays, atLocal, localDateToDate, todayLocal, type LocalDate } from '@/domain/dates';
import { dosesForDate, doseState, type DoseState, type ScheduledDose } from '@/domain/schedule';
import {
  useAppointmentsBetween,
  useLogsBetween,
  useMedicines,
  useSlots,
  useSlotTimes,
  useStockTotals,
  type Medicine,
} from '@/db/queries';
import { useDoctors } from '@/db/repos/care';
import { shareIcs } from '@/features/calendar-export';
import { doseText, formatLongDate, medicineTitle, useFormatters } from '@/format';
import { useNow } from '@/hooks/use-now';
import { useSettingsStore } from '@/state/settings-store';
import { showSnackbar } from '@/state/ui-store';
import { strings } from '@/strings';
import { icons, useAppTheme, type AppTheme, type IconName } from '@/theme';

const HOUR = 60 * 60 * 1000;

type Dot = { key: string; color: string; hollow?: boolean };

const STATE_CHIP: Record<DoseState, { kind: ChipKind; icon?: IconName }> = {
  taken: { kind: 'taken' },
  missed: { kind: 'missed' },
  due: { kind: 'due' },
  skipped: { kind: 'skipped' },
  upcoming: { kind: 'info', icon: icons.upcoming },
};

function statusColor(theme: AppTheme, status: DayStatus): Dot | null {
  switch (status) {
    case 'taken':
      return { key: status, color: theme.colors.success };
    case 'missed':
      return { key: status, color: theme.colors.error };
    case 'partial':
      return { key: status, color: theme.colors.warning };
    case 'planned':
      return { key: status, color: theme.colors.outline, hollow: true };
    default:
      return null;
  }
}

export default function CalendarScreen() {
  const router = useRouter();
  const theme = useAppTheme();
  const f = useFormatters();
  const { width } = useWindowDimensions();
  const calendars = useCalendars();
  const firstWeekday = ((calendars[0]?.firstWeekday ?? 1) - 1 + 7) % 7;
  const now = useNow();
  const today = todayLocal(now);
  const { profile, profiles } = useProfileFilter();
  const [shown, setShown] = useState<YearMonth>(() => monthOf(today));
  const [selected, setSelected] = useState<LocalDate>(today);

  const from = firstOfMonth(shown);
  const to = lastOfMonth(shown);
  const medicines = useMedicines();
  const slots = useSlots();
  const slotTimes = useSlotTimes();
  const logs = useLogsBetween(from, to);
  const totals = useStockTotals();
  const appointments = useAppointmentsBetween(atLocal(from, 0), atLocal(addDays(to, 1), 0));
  const doctors = useDoctors();
  const missedAfter = useSettingsStore((s) => s.settings.missedThresholdHours) * HOUR;

  const medById = useMemo(() => new Map(medicines.map((m) => [m.id, m])), [medicines]);
  const profileById = useMemo(() => new Map(profiles.map((p) => [p.id, p])), [profiles]);
  const visibleMeds = useMemo(
    () => (profile ? medicines.filter((m) => m.profileId === profile.id) : medicines),
    [medicines, profile],
  );

  const days = useMemo(() => {
    const logById = new Map(logs.map((l) => [l.id, l]));
    const left = daysLeftByMedicine(visibleMeds, slots, totals);
    const events = medicineEvents(visibleMeds, left, today, from, to);
    for (const a of appointments) {
      if (profile && a.profileId !== profile.id) continue;
      events.push({
        kind: 'appointment',
        date: a.visitDate || todayLocal(a.startsAt),
        profileId: a.profileId,
        id: a.id,
        minute: a.visitMinute,
        visitKind: a.kind,
        doctorId: a.doctorId,
      });
    }

    const map = new Map<
      LocalDate,
      { doses: (ScheduledDose & { state: DoseState })[]; events: CalendarEvent[] }
    >();
    const count = Number(to.slice(8, 10));
    for (let i = 0; i < count; i++) {
      const date = addDays(from, i);
      const doses = dosesForDate(date, visibleMeds, slots, slotTimes).map((d) => ({
        ...d,
        state: doseState(d.at, logById.get(d.id), now, missedAfter),
      }));
      map.set(date, { doses, events: events.filter((e) => e.date === date) });
    }
    return map;
  }, [
    logs,
    visibleMeds,
    totals,
    slots,
    slotTimes,
    appointments,
    profile,
    today,
    from,
    to,
    now,
    missedAfter,
  ]);

  const dotsFor = (date: LocalDate): { dots: Dot[]; more: number; status: DayStatus } => {
    const day = days.get(date);
    if (!day) return { dots: [], more: 0, status: 'none' };
    const status = dayStatus(day.doses.map((d) => d.state));
    const list: Dot[] = [];
    if (profile) {
      const dot = statusColor(theme, status);
      if (dot) list.push(dot);
    } else {
      const ids = [...new Set(day.doses.map((d) => d.profileId))];
      for (const id of ids) {
        const p = profileById.get(id);
        if (p) list.push({ key: id, color: theme.colors.profile[p.color] });
      }
    }
    if (day.events.length) list.push({ key: 'events', color: theme.colors.info });
    const { shown: dots, more } = visibleDots(list);
    return { dots, more, status };
  };

  const cell = Math.floor((width - theme.spacing.base * 2) / 7);
  const weeks = monthGrid(shown, firstWeekday);
  const weekdayLabels = weekdayOrder(firstWeekday).map((wd) =>
    // 2023-01-01 was a Sunday
    format(new Date(2023, 0, 1 + wd), 'EEE'),
  );
  const monthLabel = format(localDateToDate(from), 'MMMM yyyy');

  const goMonth = (delta: number) => {
    const next = shiftMonth(shown, delta);
    setShown(next);
    const nextFirst = firstOfMonth(next);
    setSelected(
      monthOf(today).year === next.year && monthOf(today).month === next.month ? today : nextFirst,
    );
  };

  const selectedDay = days.get(selected);
  const groups = useMemo(() => {
    const byMinute = new Map<number, (ScheduledDose & { state: DoseState })[]>();
    for (const d of selectedDay?.doses ?? []) {
      const list = byMinute.get(d.minuteOfDay) ?? [];
      list.push(d);
      byMinute.set(d.minuteOfDay, list);
    }
    return [...byMinute.entries()].sort((a, b) => a[0] - b[0]);
  }, [selectedDay]);

  const eventText = (e: CalendarEvent, med: Medicine | undefined) => {
    if (e.kind === 'appointment') {
      const title = strings.visits.title(
        strings.visits.kinds[e.visitKind],
        doctors.find((d) => d.id === e.doctorId)?.name ?? null,
      );
      return e.minute != null ? `${title} · ${f.time(e.minute)}` : title;
    }
    const name = med ? medicineTitle(med) : '';
    return e.kind === 'courseEnd'
      ? strings.calendar.courseEnds(name)
      : strings.calendar.refillDue(name);
  };
  const eventIcon = (e: CalendarEvent): IconName =>
    e.kind === 'appointment'
      ? e.visitKind === 'revisit'
        ? icons.revisit
        : icons.appointment
      : e.kind === 'courseEnd'
        ? icons.courseEnd
        : icons.refill;

  if (!profiles.length) {
    return (
      <Screen title={strings.calendar.title} showSettings>
        <EmptyState
          icon={icons.tabCalendarInactive}
          title={strings.calendar.emptyTitle}
          hint={strings.calendar.emptyHint}
        />
      </Screen>
    );
  }

  return (
    <Screen title={strings.calendar.title} showSettings>
      {profiles.length > 1 ? (
        <ChipRow>
          <FilterChip
            label={strings.profiles.all}
            selected={!profile}
            onPress={() => setProfileFilter('all')}
          />
          {profiles.map((p) => (
            <FilterChip
              key={p.id}
              label={p.name}
              dotColor={theme.colors.profile[p.color]}
              selected={profile?.id === p.id}
              onPress={() => setProfileFilter(p.id)}
            />
          ))}
        </ChipRow>
      ) : null}

      <View style={[styles.row, { marginTop: theme.spacing.md }]}>
        <IconButton
          icon={icons.chevronLeft}
          accessibilityLabel={strings.calendar.prevMonth}
          onPress={() => goMonth(-1)}
        />
        <AppText variant="headline-md" style={styles.center} accessibilityRole="header">
          {monthLabel}
        </AppText>
        <IconButton
          icon={icons.chevronRight}
          accessibilityLabel={strings.calendar.nextMonth}
          onPress={() => goMonth(1)}
        />
      </View>

      <View style={styles.row} importantForAccessibility="no-hide-descendants">
        {weekdayLabels.map((label) => (
          <View key={label} style={{ width: cell, alignItems: 'center' }}>
            <AppText
              variant="body-sm"
              tone="variant"
              numberOfLines={1}
              adjustsFontSizeToFit
              maxFontSizeMultiplier={1.5}>
              {label}
            </AppText>
          </View>
        ))}
      </View>

      {weeks.map((week, wi) => (
        <View key={wi} style={styles.row}>
          {week.map((date, di) => {
            if (!date)
              return (
                <View key={di} style={{ width: cell, height: theme.sizes.calendarCellHeight }} />
              );
            const { dots, more, status } = dotsFor(date);
            const isToday = date === today;
            const isSelected = date === selected;
            const events = days.get(date)?.events.length ?? 0;
            const label = [
              formatLongDate(date),
              isToday ? strings.calendar.today : null,
              strings.calendar.dayStatus[status],
              events ? strings.calendar.eventCount(events) : null,
            ]
              .filter(Boolean)
              .join(', ');
            return (
              <Pressable
                key={date}
                onPress={() => setSelected(date)}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
                accessibilityLabel={label}
                style={{
                  width: cell,
                  minHeight: theme.sizes.calendarCellHeight,
                  alignItems: 'center',
                  paddingTop: theme.spacing.xs,
                  gap: theme.spacing.xs,
                }}>
                <View
                  style={[
                    styles.dayCircle,
                    {
                      width: theme.sizes.calendarDaySelected,
                      height: theme.sizes.calendarDaySelected,
                      borderRadius: theme.radius.full,
                      backgroundColor: isSelected ? theme.colors.primary : undefined,
                      borderWidth: isToday && !isSelected ? theme.sizes.todayRing : 0,
                      borderColor: theme.colors.primary,
                    },
                  ]}>
                  <AppText
                    variant="label-md"
                    maxFontSizeMultiplier={1.3}
                    style={{ color: isSelected ? theme.colors.onPrimary : theme.colors.onSurface }}>
                    {String(Number(date.slice(8, 10)))}
                  </AppText>
                </View>
                <View style={[styles.row, { gap: theme.spacing.xs, alignItems: 'center' }]}>
                  {dots.map((d) => (
                    <View
                      key={d.key}
                      style={{
                        width: theme.sizes.calendarDot,
                        height: theme.sizes.calendarDot,
                        borderRadius: theme.radius.full,
                        backgroundColor: d.hollow ? undefined : d.color,
                        borderWidth: d.hollow ? theme.sizes.stroke : 0,
                        borderColor: d.color,
                      }}
                    />
                  ))}
                  {more ? (
                    <AppText variant="body-sm" tone="variant" maxFontSizeMultiplier={1}>
                      {`+${more}`}
                    </AppText>
                  ) : null}
                </View>
              </Pressable>
            );
          })}
        </View>
      ))}

      <AppText
        variant="headline-md"
        accessibilityRole="header"
        style={{ marginTop: theme.spacing.lg, marginBottom: theme.spacing.sm }}>
        {formatLongDate(selected)}
      </AppText>

      {groups.length === 0 ? (
        <AppText variant="body-lg" tone="variant">
          {strings.calendar.noDoses}
        </AppText>
      ) : (
        groups.map(([minute, doses]) => (
          <View key={minute} style={{ marginBottom: theme.spacing.md, gap: theme.spacing.sm }}>
            <AppText variant="label-lg">{f.time(minute)}</AppText>
            {doses.map((d) => {
              const med = medById.get(d.medicineId);
              if (!med) return null;
              const owner = profileById.get(d.profileId);
              const chip = STATE_CHIP[d.state];
              return (
                <Pressable
                  key={d.id}
                  accessibilityRole="button"
                  onPress={() =>
                    router.push({ pathname: '/medicine/[id]', params: { id: med.id } })
                  }
                  style={[
                    styles.doseRow,
                    {
                      gap: theme.spacing.md,
                      padding: theme.spacing.md,
                      borderRadius: theme.radius.md,
                      backgroundColor: theme.colors.surfaceRaised,
                      minHeight: theme.sizes.listRow,
                    },
                  ]}>
                  {!profile && owner ? (
                    <Avatar name={owner.name} color={owner.color} size="card" />
                  ) : null}
                  <View style={styles.grow}>
                    <AppText variant="label-lg">{medicineTitle(med)}</AppText>
                    <AppText variant="body-md" tone="variant">
                      {[
                        doseText(med.type, med.doseUnit, d.amount),
                        !profile && owner ? owner.name : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </AppText>
                  </View>
                  <StatusChip kind={chip.kind} icon={chip.icon} label={strings.status[d.state]} />
                </Pressable>
              );
            })}
          </View>
        ))
      )}

      {selectedDay?.events.length ? (
        <View style={{ marginTop: theme.spacing.md, gap: theme.spacing.sm }}>
          <AppText variant="label-lg">{strings.calendar.events}</AppText>
          {selectedDay.events.map((e, i) => {
            const med = e.kind === 'appointment' ? undefined : medById.get(e.medicineId);
            const owner = profileById.get(e.profileId);
            return (
              <View
                key={`${e.kind}-${i}`}
                style={[
                  styles.doseRow,
                  { gap: theme.spacing.md, minHeight: theme.sizes.touchTarget },
                ]}>
                <AppIcon name={eventIcon(e)} color={theme.colors.info} />
                <View style={styles.grow}>
                  <AppText variant="body-lg">{eventText(e, med)}</AppText>
                  {!profile && owner ? (
                    <AppText variant="body-md" tone="variant">
                      {owner.name}
                    </AppText>
                  ) : null}
                </View>
              </View>
            );
          })}
        </View>
      ) : null}
      <View style={{ marginTop: theme.spacing.xl }}>
        <ListRow
          icon={icons.export}
          title={strings.calendarExport.exportIcs}
          subtitle={strings.calendarExport.exportIcsHint}
          onPress={() =>
            void shareIcs(profile?.id).then(
              (r) => r === 'empty' && showSnackbar(strings.calendarExport.nothing),
            )
          }
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  center: { flex: 1, textAlign: 'center' },
  dayCircle: { alignItems: 'center', justifyContent: 'center' },
  doseRow: { flexDirection: 'row', alignItems: 'center' },
  grow: { flex: 1 },
});

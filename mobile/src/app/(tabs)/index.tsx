import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Linking, View, type ScrollView } from 'react-native';

import { Banner } from '@/components/Banner';
import { DoseCard, type DoseCardModel } from '@/components/DoseCard';
import { EmptyState } from '@/components/EmptyState';
import { useProfileFilter } from '@/components/ProfileSwitcher';
import { Screen } from '@/components/Screen';
import { SectionHeader } from '@/components/SectionHeader';
import { DAY_SLOTS, type DaySlot } from '@/domain/constants';
import { isCourseActiveOn } from '@/domain/course';
import { todayLocal } from '@/domain/dates';
import { dosesForDate, doseState, type DoseState, type ScheduledDose } from '@/domain/schedule';
import { photoUri } from '@/features/photos';
import {
  useAsNeededLastTaken,
  useDevicePrefs,
  useFirstPhotos,
  useLogsOn,
  useMedicines,
  useSlots,
  useSlotTimes,
  type Medicine,
} from '@/db/queries';
import { markDose, takeAsNeeded, undoDose } from '@/db/repos/doses';
import { needsAutostart, openAutostartSettings } from '@/features/device-health';
import { VisitCards } from '@/features/VisitCards';
import { requestExactAlarms, requestNotifications } from '@/features/reminders';
import {
  doseText,
  formatAgo,
  formatLongDate,
  medicineTitle,
  spoken,
  useFormatters,
} from '@/format';
import { useNow } from '@/hooks/use-now';
import { useReminderPermissions } from '@/hooks/use-reminder-permissions';
import { useSettingsStore } from '@/state/settings-store';
import { showSnackbar } from '@/state/ui-store';
import { strings } from '@/strings';
import { syncAll } from '@/sync/wifi';
import { icons, medicineTypeIcons, type IconName } from '@/theme';

const HOUR = 60 * 60 * 1000;
const SLOT_ICONS: Record<DaySlot, IconName> = {
  morning: icons.morning,
  noon: icons.noon,
  night: icons.night,
};

type Section = {
  key: string;
  icon: IconName;
  title: string;
  time?: string;
  firstAt: number;
  cards: { dose: ScheduledDose; model: DoseCardModel }[];
};

function haptic() {
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
}

export default function TodayScreen() {
  const router = useRouter();
  const f = useFormatters();
  const [pulling, setPulling] = useState(false);
  const now = useNow();
  const today = todayLocal(now);
  const { profile, profiles } = useProfileFilter();
  const medicines = useMedicines();
  const slots = useSlots();
  const slotTimes = useSlotTimes();
  const logs = useLogsOn(today);
  const photos = useFirstPhotos();
  const lastAsNeeded = useAsNeededLastTaken();
  const prefs = useDevicePrefs();
  const missedAfter = useSettingsStore((s) => s.settings.missedThresholdHours) * HOUR;
  const autostartHintDone = useSettingsStore((s) => s.settings.autostartHintDone);
  const updateSetting = useSettingsStore((s) => s.update);
  const permissions = useReminderPermissions();
  const [justTaken, setJustTaken] = useState<string | null>(null);

  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const sectionY = useRef(new Map<string, number>());
  const scrolledTo = useRef<string | null>(null);

  const visible = useMemo(
    () => medicines.filter((m) => !profile || m.profileId === profile.id),
    [medicines, profile],
  );
  const medById = useMemo(() => new Map(medicines.map((m) => [m.id, m])), [medicines]);
  const profileById = useMemo(() => new Map(profiles.map((p) => [p.id, p])), [profiles]);
  const showProfileLine = !profile && profiles.length > 1;

  const doses = useMemo(
    () => dosesForDate(today, visible, slots, slotTimes),
    [today, visible, slots, slotTimes],
  );
  const logById = useMemo(() => new Map(logs.map((l) => [l.id, l])), [logs]);

  const cardFor = (dose: ScheduledDose, med: Medicine): DoseCardModel => {
    const log = logById.get(dose.id);
    const state = doseState(dose.at, log, now, missedAfter);
    const title = medicineTitle(med);
    const detail = `${doseText(med.type, med.doseUnit, dose.amount)} · ${strings.meal[med.mealTiming]}`;
    const timeText = f.time(dose.minuteOfDay);
    const owner = showProfileLine ? profileById.get(dose.profileId) : undefined;
    const photo = photos.get(med.id);
    return {
      key: dose.id,
      kind: 'scheduled',
      state,
      name: med.name,
      title,
      detail,
      type: med.type,
      timeText,
      takenText: log?.takenAt ? strings.status.takenAt(f.clock(log.takenAt)) : undefined,
      photoUri: photo ? photoUri(photo.fileName) : undefined,
      profile: owner ? { name: owner.name, avatar: owner.avatar } : undefined,
      a11yLabel: strings.a11y.doseCard([
        owner?.name ?? '',
        spoken(title),
        spoken(detail),
        timeText,
        stateWord(state),
      ]),
    };
  };

  const sections = useMemo(() => {
    const map = new Map<string, Section>();
    for (const dose of doses) {
      const med = medById.get(dose.medicineId);
      if (!med) continue;
      const key = dose.fixedSlot ?? `custom:${dose.minuteOfDay}`;
      const section = map.get(key) ?? {
        key,
        icon: dose.fixedSlot ? SLOT_ICONS[dose.fixedSlot] : icons.customTime,
        title: dose.fixedSlot ? strings.slots[dose.fixedSlot] : f.time(dose.minuteOfDay),
        firstAt: dose.at,
        cards: [],
      };
      section.cards.push({ dose, model: cardFor(dose, med) });
      section.firstAt = Math.min(section.firstAt, dose.at);
      map.set(key, section);
    }
    for (const section of map.values()) {
      const minutes = new Set(section.cards.map((c) => c.dose.minuteOfDay));
      const [only] = minutes;
      if (minutes.size === 1 && only != null && DAY_SLOTS.some((s) => s === section.key)) {
        section.time = f.time(only);
      }
    }
    return [...map.values()].sort((a, b) => a.firstAt - b.firstAt);
    // cardFor reads the same inputs listed here
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doses, medById, logById, now, missedAfter, photos, showProfileLine, profileById, f]);

  const asNeeded = useMemo(
    () =>
      visible.filter(
        (m) =>
          m.asNeeded &&
          m.pausedAt == null &&
          isCourseActiveOn({ startDate: m.courseStartDate, days: m.courseDays }, today),
      ),
    [visible, today],
  );

  const open = doses.filter((d) => {
    const s = doseState(d.at, logById.get(d.id), now, missedAfter);
    return s !== 'taken' && s !== 'skipped';
  }).length;

  // Bring the current section into view once per day.
  useEffect(() => {
    if (scrolledTo.current === today || !sections.length) return;
    const current =
      sections.find((s) =>
        s.cards.some((c) => c.model.state === 'due' || c.model.state === 'missed'),
      ) ?? sections.find((s) => s.cards.some((c) => c.model.state === 'upcoming'));
    // Already at the top when the current section is the first one; keep banners in view.
    if (current === sections[0]) {
      scrolledTo.current = today;
      return;
    }
    const y = current ? sectionY.current.get(current.key) : undefined;
    if (y == null) return;
    scrolledTo.current = today;
    scrollRef.current?.scrollTo({ y: Math.max(0, y), animated: false });
  });

  const mark = (dose: ScheduledDose, status: 'taken' | 'skipped') => {
    markDose(dose, status);
    if (status === 'taken') {
      haptic();
      setJustTaken(dose.id);
    }
    showSnackbar(status === 'taken' ? strings.today.markedTaken : strings.today.markedSkipped, {
      label: strings.common.undo,
      onPress: () => undoDose(dose.id),
    });
  };

  const takeOne = (med: Medicine) => {
    const id = takeAsNeeded(med.id, med.profileId, med.asNeededAmount);
    haptic();
    setJustTaken(id);
    showSnackbar(strings.today.markedTaken, {
      label: strings.common.undo,
      onPress: () => undoDose(id),
    });
  };

  const remindersWanted = profiles.some((p) => prefs.get(p.id)?.remindOnDevice);
  const subtitle = strings.today.subtitle(formatLongDate(today), open);

  let body;
  if (!profiles.length) {
    body = (
      <EmptyState
        icon={icons.profiles}
        title={strings.today.noProfilesTitle}
        hint={strings.today.noProfilesHint}
        actionLabel={strings.profiles.add}
        onAction={() => router.push('/profile/new')}
      />
    );
  } else if (!visible.length) {
    body = (
      <EmptyState
        icon={medicineTypeIcons.tablet}
        title={strings.today.emptyTitle}
        hint={strings.today.emptyHint}
        actionLabel={strings.medicines.add}
        onAction={() => router.push('/medicine/new')}
      />
    );
  } else if (!sections.length && !asNeeded.length) {
    body = (
      <EmptyState
        icon={icons.taken}
        title={strings.today.nothingTitle}
        hint={strings.today.nothingHint}
      />
    );
  } else {
    body = (
      <>
        {sections.map((section) => {
          const taken = section.cards.filter((c) => c.model.state === 'taken').length;
          return (
            <View
              key={section.key}
              onLayout={(e) => sectionY.current.set(section.key, e.nativeEvent.layout.y)}>
              <SectionHeader
                icon={section.icon}
                title={section.title}
                time={section.time}
                progress={strings.today.progress(taken, section.cards.length)}
              />
              {section.cards.map(({ dose, model }) => (
                <DoseCard
                  key={model.key}
                  model={model}
                  animateCheck={justTaken === dose.id}
                  onOpen={() =>
                    router.push({ pathname: '/medicine/[id]', params: { id: dose.medicineId } })
                  }
                  onTaken={() => mark(dose, 'taken')}
                  onSkip={() => mark(dose, 'skipped')}
                  onUndo={() => undoDose(dose.id)}
                />
              ))}
            </View>
          );
        })}
        {asNeeded.length ? (
          <View>
            <SectionHeader icon={icons.asNeeded} title={strings.slots.asNeeded} />
            {asNeeded.map((med) => {
              const last = lastAsNeeded.get(med.id);
              const owner = showProfileLine ? profileById.get(med.profileId) : undefined;
              const photo = photos.get(med.id);
              const title = medicineTitle(med);
              const detail = `${doseText(med.type, med.doseUnit, med.asNeededAmount)} · ${strings.meal[med.mealTiming]}`;
              const lastText = last
                ? strings.today.lastTaken(formatAgo(last.takenAt, now))
                : strings.today.notTakenYet;
              return (
                <DoseCard
                  key={med.id}
                  model={{
                    key: med.id,
                    kind: 'asNeeded',
                    state: null,
                    name: med.name,
                    title,
                    detail,
                    type: med.type,
                    lastTakenText: lastText,
                    photoUri: photo ? photoUri(photo.fileName) : undefined,
                    profile: owner ? { name: owner.name, avatar: owner.avatar } : undefined,
                    a11yLabel: strings.a11y.doseCard([
                      owner?.name ?? '',
                      spoken(title),
                      spoken(detail),
                      strings.slots.asNeeded,
                      lastText,
                    ]),
                  }}
                  animateCheck={false}
                  onOpen={() => router.push({ pathname: '/medicine/[id]', params: { id: med.id } })}
                  onTaken={() => takeOne(med)}
                  onSkip={() => undefined}
                  onUndo={() => undefined}
                />
              );
            })}
          </View>
        ) : null}
      </>
    );
  }

  return (
    <Screen
      title={strings.today.title}
      subtitle={subtitle}
      showProfile
      showSettings
      scrollRef={scrollRef}
      refreshing={pulling}
      onRefresh={() => {
        setPulling(true);
        void syncAll().finally(() => setPulling(false));
      }}>
      {remindersWanted && permissions.notifications === false ? (
        <Banner
          icon={icons.bellOff}
          title={strings.today.notificationsOffTitle}
          body={strings.today.notificationsOffHint}
          actionLabel={strings.today.turnOn}
          onAction={() =>
            void requestNotifications().then((granted) => {
              if (!granted) void Linking.openSettings();
              permissions.refresh();
            })
          }
        />
      ) : null}
      {remindersWanted && permissions.notifications && permissions.exact === false ? (
        <Banner
          icon={icons.time}
          title={strings.today.exactOffTitle}
          body={strings.today.exactOffHint}
          actionLabel={strings.today.allowExact}
          onAction={() => void requestExactAlarms()}
        />
      ) : null}
      {remindersWanted &&
      permissions.notifications &&
      permissions.exact &&
      !autostartHintDone &&
      needsAutostart() ? (
        <Banner
          icon={icons.battery}
          title={strings.today.autostartTitle}
          body={strings.today.autostartHint}
          actionLabel={strings.today.openAutostart}
          onAction={() => void openAutostartSettings()}
          secondaryLabel={strings.today.autostartDone}
          onSecondary={() => void updateSetting('autostartHintDone', true)}
        />
      ) : null}
      <VisitCards profileId={profile?.id} />
      {body}
    </Screen>
  );
}

function stateWord(state: DoseState): string {
  return {
    upcoming: strings.status.upcoming,
    due: strings.status.due,
    missed: strings.status.missed,
    taken: strings.status.taken,
    skipped: strings.status.skipped,
  }[state];
}

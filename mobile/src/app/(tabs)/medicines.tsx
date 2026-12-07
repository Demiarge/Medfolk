import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { FAB } from 'react-native-paper';

import { AppIcon } from '@/components/AppIcon';
import { AppText } from '@/components/AppText';
import { Avatar } from '@/components/Avatar';
import { Card } from '@/components/Card';
import { ChipRow, FilterChip } from '@/components/Chips';
import { EmptyState } from '@/components/EmptyState';
import { useProfileFilter } from '@/components/ProfileSwitcher';
import { Screen } from '@/components/Screen';
import { StatusChip } from '@/components/StatusChip';
import { TextField } from '@/components/TextField';
import type { DaySlot } from '@/domain/constants';
import { isCourseFinished } from '@/domain/course';
import { todayLocal } from '@/domain/dates';
import { dailyAmount, formatPattern } from '@/domain/dose';
import { groupByPrescription } from '@/domain/prescriptions';
import { daysLeft, stockLevel } from '@/domain/stock';
import { photoUri } from '@/features/photos';
import {
  useFirstPhotos,
  useMedicines,
  useSlots,
  useStockTotals,
  type Medicine,
  type MedicineSlot,
} from '@/db/queries';
import { usePrescriptions, type Prescription } from '@/db/repos/care';
import { medicineTitle } from '@/format';
import { useSettingsStore } from '@/state/settings-store';
import { strings } from '@/strings';
import { icons, medicineTypeIcons, useAppTheme } from '@/theme';

type Filter = 'active' | 'paused' | 'finished';

function statusOf(med: Medicine, today: string): Filter {
  if (med.pausedAt != null) return 'paused';
  if (isCourseFinished({ startDate: med.courseStartDate, days: med.courseDays }, today)) {
    return 'finished';
  }
  return 'active';
}

function pattern(slots: MedicineSlot[]): Record<DaySlot, number> {
  const amounts = { morning: 0, noon: 0, night: 0 };
  for (const s of slots) {
    if (s.slot !== 'custom') amounts[s.slot] = s.amount;
  }
  return amounts;
}

function MedicineRow({
  med,
  slots,
  stockLine,
  level,
  photo,
}: {
  med: Medicine;
  slots: MedicineSlot[];
  stockLine?: string;
  level: ReturnType<typeof stockLevel>;
  photo?: string;
}) {
  const router = useRouter();
  const theme = useAppTheme();
  const status = statusOf(med, todayLocal());
  const customCount = slots.filter((s) => s.slot === 'custom').length;
  const schedule = med.asNeeded
    ? strings.slots.asNeeded
    : [
        med.timesPerDay != null
          ? strings.medicines.timesADay(customCount)
          : formatPattern(pattern(slots)),
        med.timesPerDay == null && customCount ? strings.medicines.extraTimes(customCount) : '',
        strings.meal[med.mealTiming],
      ]
        .filter(Boolean)
        .join(' · ');
  return (
    <Card
      onPress={() => router.push({ pathname: '/medicine/[id]', params: { id: med.id } })}
      accessibilityLabel={[medicineTitle(med), schedule, stockLine].filter(Boolean).join(', ')}
      style={{ marginBottom: theme.spacing.md }}>
      <View style={[styles.row, { gap: theme.spacing.md }]}>
        {photo ? (
          <Image
            source={{ uri: photo }}
            contentFit="cover"
            style={{
              width: theme.sizes.doseCardPhoto,
              height: theme.sizes.doseCardPhoto,
              borderRadius: theme.radius.sm,
              borderWidth: theme.sizes.stroke,
              borderColor: theme.colors.outlineVariant,
            }}
          />
        ) : (
          <View
            style={[
              styles.center,
              {
                width: theme.sizes.doseCardPhoto,
                height: theme.sizes.doseCardPhoto,
                borderRadius: theme.radius.sm,
                backgroundColor: theme.colors.surfacePressed,
              },
            ]}>
            <AppIcon name={medicineTypeIcons[med.type]} />
          </View>
        )}
        <View style={[styles.flex, { gap: theme.spacing.xs }]}>
          <AppText variant="headline-md">{medicineTitle(med)}</AppText>
          <AppText variant="body-md" tone="variant">
            {schedule}
          </AppText>
          {stockLine ? (
            <AppText variant="body-sm" tone="variant">
              {stockLine}
            </AppText>
          ) : null}
          <ChipRow>
            {status === 'paused' ? (
              <StatusChip kind="skipped" icon={icons.pause} label={strings.status.paused} />
            ) : null}
            {status === 'finished' ? (
              <StatusChip kind="skipped" icon={icons.taken} label={strings.status.finished} />
            ) : null}
            {level === 'low' ? (
              <StatusChip kind="due" icon={icons.stock} label={strings.status.lowStock} />
            ) : null}
            {level === 'empty' ? (
              <StatusChip kind="missed" icon={icons.stock} label={strings.status.outOfStock} />
            ) : null}
          </ChipRow>
        </View>
      </View>
    </Card>
  );
}

function PrescriptionHeader({ prescription }: { prescription: Prescription | null }) {
  const router = useRouter();
  const theme = useAppTheme();
  const spacing = {
    gap: theme.spacing.sm,
    marginTop: theme.spacing.sm,
    marginBottom: theme.spacing.md,
  };
  if (!prescription) {
    return (
      <View accessibilityRole="header" style={[styles.row, spacing]}>
        <AppIcon name={icons.tabMedicines} color={theme.colors.onSurfaceVariant} />
        <AppText variant="label-lg" tone="variant" style={styles.flex}>
          {strings.medicines.noPrescription}
        </AppText>
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={strings.medicines.openPrescription}
      onPress={() =>
        router.push({
          pathname: '/prescription/[id]',
          params: { id: prescription.id, profileId: prescription.profileId },
        })
      }
      android_ripple={{ color: theme.colors.ripple }}
      style={[styles.row, spacing, { minHeight: theme.sizes.touchTarget }]}>
      <AppIcon name={icons.prescription} color={theme.colors.primary} />
      <AppText variant="label-lg" style={[styles.flex, { color: theme.colors.primary }]}>
        {prescription.title}
      </AppText>
      <AppIcon name={icons.chevronRight} color={theme.colors.primary} />
    </Pressable>
  );
}

export default function MedicinesScreen() {
  const router = useRouter();
  const theme = useAppTheme();
  const { profile, profiles } = useProfileFilter();
  const medicines = useMedicines();
  const slots = useSlots();
  const totals = useStockTotals();
  const photos = useFirstPhotos();
  const prescriptions = usePrescriptions();
  const lowDays = useSettingsStore((s) => s.settings.lowStockDays);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('active');
  const today = todayLocal();

  const slotsByMed = useMemo(() => {
    const map = new Map<string, MedicineSlot[]>();
    for (const s of slots) map.set(s.medicineId, [...(map.get(s.medicineId) ?? []), s]);
    return map;
  }, [slots]);

  const q = query.trim().toLocaleLowerCase();
  const shown = medicines.filter(
    (m) =>
      (!profile || m.profileId === profile.id) &&
      statusOf(m, today) === filter &&
      (!q || m.name.toLocaleLowerCase().includes(q)),
  );
  const groups = (profile ? [profile] : profiles)
    .map((p) => ({ profile: p, meds: shown.filter((m) => m.profileId === p.id) }))
    .filter((g) => g.meds.length);

  const onAdd = () => router.push(profiles.length ? '/medicine/new' : '/profile/new');

  const anyMedicine = medicines.some((m) => !profile || m.profileId === profile.id);

  return (
    <Screen
      title={strings.medicines.title}
      showProfile
      showSettings
      overlay={
        <FAB
          icon={icons.add}
          label={strings.medicines.add}
          onPress={onAdd}
          color={theme.colors.onPrimary}
          rippleColor={theme.colors.ripple}
          accessibilityLabel={strings.medicines.add}
          style={{
            position: 'absolute',
            right: theme.spacing.base,
            bottom: theme.spacing.base,
            backgroundColor: theme.colors.primary,
            borderRadius: theme.radius.xl,
          }}
        />
      }>
      {!anyMedicine ? (
        <EmptyState
          icon={icons.tabMedicines}
          title={strings.medicines.emptyTitle}
          hint={strings.medicines.emptyHint}
        />
      ) : (
        <View style={{ gap: theme.spacing.md }}>
          <TextField label={strings.medicines.search} value={query} onChangeText={setQuery} />
          <ChipRow>
            {(['active', 'paused', 'finished'] as const).map((key) => (
              <FilterChip
                key={key}
                label={strings.medicines.filters[key]}
                selected={filter === key}
                onPress={() => setFilter(key)}
              />
            ))}
          </ChipRow>
          {groups.length ? (
            groups.map((group) => (
              <View key={group.profile.id}>
                {!profile ? (
                  <View
                    accessibilityRole="header"
                    style={[
                      styles.row,
                      { gap: theme.spacing.sm, marginVertical: theme.spacing.md },
                    ]}>
                    <Avatar name={group.profile.name} avatar={group.profile.avatar} size="card" />
                    <AppText variant="headline-md">{group.profile.name}</AppText>
                  </View>
                ) : null}
                {groupByPrescription(group.meds, prescriptions).map((pg, _, all) => (
                  <View key={pg.prescription?.id ?? 'none'}>
                    {/* With no prescriptions at all, a lone "Not from a prescription" is noise. */}
                    {pg.prescription || all.length > 1 ? (
                      <PrescriptionHeader prescription={pg.prescription} />
                    ) : null}
                    {pg.meds.map((med) => {
                      const medSlots = slotsByMed.get(med.id) ?? [];
                      const t = totals.get(med.id);
                      const stock =
                        med.stockQty == null || med.doseUnit === 'use'
                          ? null
                          : med.stockQty + (t?.added ?? 0) - (t?.taken ?? 0);
                      const perDay = med.asNeeded ? 0 : dailyAmount(medSlots.map((s) => s.amount));
                      const days = daysLeft(stock, perDay);
                      const photo = photos.get(med.id);
                      return (
                        <MedicineRow
                          key={med.id}
                          med={med}
                          slots={medSlots}
                          stockLine={days != null ? strings.medicines.daysLeft(days) : undefined}
                          level={stockLevel(stock, days, lowDays)}
                          photo={photo ? photoUri(photo.fileName) : undefined}
                        />
                      );
                    })}
                  </View>
                ))}
              </View>
            ))
          ) : (
            <AppText variant="body-md" tone="variant">
              {strings.medicines.noMatches}
            </AppText>
          )}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  center: { alignItems: 'center', justifyContent: 'center' },
  flex: { flex: 1 },
});

import { format } from 'date-fns';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppIcon } from '@/components/AppIcon';
import { AppText } from '@/components/AppText';
import { Avatar } from '@/components/Avatar';
import { EmptyState } from '@/components/EmptyState';
import { IconButton } from '@/components/IconButton';
import { ProfileChips, useProfileFilter } from '@/components/ProfileSwitcher';
import { Screen } from '@/components/Screen';
import { firstOfMonth, monthOf, shiftMonth, type YearMonth } from '@/domain/calendar';
import { localDateToDate, todayLocal } from '@/domain/dates';
import { monthSpending } from '@/domain/spending';
import { useAllPrices, useMedicines } from '@/db/queries';
import { medicineTitle, useFormatters } from '@/format';
import { useSettingsStore } from '@/state/settings-store';
import { strings } from '@/strings';
import { icons, useAppTheme } from '@/theme';

export default function SpendingScreen() {
  const router = useRouter();
  const theme = useAppTheme();
  const f = useFormatters();
  const currency = useSettingsStore((s) => s.settings.currency);
  const { profile, profiles } = useProfileFilter();
  const prices = useAllPrices();
  const medicines = useMedicines();
  const [shown, setShown] = useState<YearMonth>(() => monthOf(todayLocal()));

  const medById = useMemo(() => new Map(medicines.map((m) => [m.id, m])), [medicines]);
  const profileById = useMemo(() => new Map(profiles.map((p) => [p.id, p])), [profiles]);
  const month = useMemo(
    () =>
      monthSpending(
        profile ? prices.filter((p) => p.profileId === profile.id) : prices,
        shown,
        currency,
      ),
    [prices, profile, shown, currency],
  );

  const thisMonth = monthOf(todayLocal());
  const atCurrent = shown.year === thisMonth.year && shown.month === thisMonth.month;
  const maxProfile = Math.max(1, ...month.byProfile.map((p) => p.totalMinor));

  if (!prices.length) {
    return (
      <Screen title={strings.spending.title} back padBottomInset>
        <ProfileChips />
        <EmptyState
          icon={icons.spending}
          title={strings.spending.emptyTitle}
          hint={strings.spending.emptyHint}
        />
      </Screen>
    );
  }

  return (
    <Screen title={strings.spending.title} back padBottomInset>
      <ProfileChips />
      <View style={[styles.row, { marginTop: theme.spacing.md }]}>
        <IconButton
          icon={icons.chevronLeft}
          accessibilityLabel={strings.spending.prevMonth}
          onPress={() => setShown(shiftMonth(shown, -1))}
        />
        <AppText variant="headline-md" style={styles.center} accessibilityRole="header">
          {format(localDateToDate(firstOfMonth(shown)), 'MMMM yyyy')}
        </AppText>
        <IconButton
          icon={icons.chevronRight}
          accessibilityLabel={strings.spending.nextMonth}
          disabled={atCurrent}
          onPress={() => setShown(shiftMonth(shown, 1))}
        />
      </View>

      <View
        style={{
          marginTop: theme.spacing.md,
          padding: theme.spacing.base,
          gap: theme.spacing.xs,
          borderRadius: theme.radius.lg,
          backgroundColor: theme.colors.surfaceRaised,
        }}>
        <AppText variant="label-md" tone="variant">
          {strings.spending.total}
        </AppText>
        <AppText variant="number-lg">{f.money(month.totalMinor)}</AppText>
        {month.savedMinor > 0 ? (
          <View style={[styles.row, { gap: theme.spacing.sm }]}>
            <AppIcon name={icons.lowestPrice} color={theme.colors.success} />
            <AppText variant="body-lg" style={styles.shrink}>
              {strings.spending.saved(f.money(month.savedMinor))}
            </AppText>
          </View>
        ) : null}
      </View>

      {month.totalMinor === 0 ? (
        <AppText variant="body-lg" tone="variant" style={{ marginTop: theme.spacing.lg }}>
          {strings.spending.noneThisMonth}
        </AppText>
      ) : null}

      {!profile && month.byProfile.length > 0 ? (
        <View style={{ marginTop: theme.spacing.lg, gap: theme.spacing.md }}>
          <AppText variant="label-lg" accessibilityRole="header">
            {strings.spending.byProfile}
          </AppText>
          {month.byProfile.map((p) => {
            const owner = profileById.get(p.profileId);
            const pct = `${Math.max(2, Math.round((p.totalMinor / maxProfile) * 100))}%` as const;
            return (
              <View
                key={p.profileId}
                accessible
                accessibilityLabel={`${owner?.name ?? ''}, ${f.money(p.totalMinor)}`}
                style={{ gap: theme.spacing.xs }}>
                <View style={[styles.row, styles.between]}>
                  <View style={[styles.row, styles.shrink, { gap: theme.spacing.sm }]}>
                    {owner ? <Avatar name={owner.name} avatar={owner.avatar} size="card" /> : null}
                    <AppText variant="body-lg" style={styles.shrink}>
                      {owner?.name ?? ''}
                    </AppText>
                  </View>
                  <AppText variant="label-lg">{f.money(p.totalMinor)}</AppText>
                </View>
                <View
                  style={{
                    height: theme.sizes.meter,
                    borderRadius: theme.radius.full,
                    backgroundColor: theme.colors.surfacePressed,
                    overflow: 'hidden',
                  }}>
                  <View
                    style={{
                      width: pct,
                      height: '100%',
                      borderRadius: theme.radius.full,
                      backgroundColor: theme.colors.onSurface,
                    }}
                  />
                </View>
              </View>
            );
          })}
        </View>
      ) : null}

      {month.byMedicine.length > 0 ? (
        <View style={{ marginTop: theme.spacing.lg, gap: theme.spacing.sm }}>
          <AppText variant="label-lg" accessibilityRole="header">
            {strings.spending.byMedicine}
          </AppText>
          {month.byMedicine.map((m) => {
            const med = medById.get(m.medicineId);
            const owner = profileById.get(m.profileId);
            return (
              <Pressable
                key={m.medicineId}
                accessibilityRole="button"
                disabled={!med}
                onPress={() =>
                  router.push({ pathname: '/medicine/prices/[id]', params: { id: m.medicineId } })
                }
                style={[
                  styles.row,
                  {
                    gap: theme.spacing.md,
                    padding: theme.spacing.md,
                    minHeight: theme.sizes.listRow,
                    borderRadius: theme.radius.md,
                    backgroundColor: theme.colors.surfaceRaised,
                  },
                ]}>
                <View style={styles.flex}>
                  <AppText variant="label-lg">{med ? medicineTitle(med) : ''}</AppText>
                  <AppText variant="body-md" tone="variant">
                    {[strings.spending.packs(m.packs), !profile ? owner?.name : null]
                      .filter(Boolean)
                      .join(' · ')}
                  </AppText>
                </View>
                <AppText variant="label-lg">{f.money(m.totalMinor)}</AppText>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {month.otherCurrency > 0 ? (
        <AppText variant="body-md" tone="variant" style={{ marginTop: theme.spacing.md }}>
          {strings.spending.otherCurrency(month.otherCurrency)}
        </AppText>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  between: { justifyContent: 'space-between' },
  center: { flex: 1, textAlign: 'center' },
  flex: { flex: 1 },
  shrink: { flexShrink: 1 },
});

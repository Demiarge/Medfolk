import { useRouter, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Menu } from 'react-native-paper';

import { AppButton } from '@/components/AppButton';
import { AppIcon } from '@/components/AppIcon';
import { AppText } from '@/components/AppText';
import { Banner } from '@/components/Banner';
import { Card } from '@/components/Card';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { EmptyState } from '@/components/EmptyState';
import { IconButton } from '@/components/IconButton';
import { Meter } from '@/components/Meter';
import { PhotoStrip } from '@/components/PhotoStrip';
import { PriceRow } from '@/components/PriceRow';
import { PriceSheet } from '@/components/PriceSheet';
import { ListRow } from '@/components/ListRow';
import { Screen } from '@/components/Screen';
import { Sheet } from '@/components/Sheet';
import { StatusChip } from '@/components/StatusChip';
import { TextField } from '@/components/TextField';
import { courseDay, courseEndDate, isCourseFinished } from '@/domain/course';
import { todayLocal } from '@/domain/dates';
import { dailyAmount, formatAmount, formatPattern, parseAmount, roundQty } from '@/domain/dose';
import { lowestPriced } from '@/domain/money';
import { slotMinute } from '@/domain/schedule';
import { daysLeft, stockLevel } from '@/domain/stock';
import {
  useMedicine,
  usePharmacies,
  usePrices,
  useSlots,
  useSlotTimes,
  useStockTotals,
  type Medicine,
  type PriceEntry,
} from '@/db/queries';
import { deleteMedicine, setPaused, setStockCount } from '@/db/repos/medicines';
import { useDoctors, usePrescriptions } from '@/db/repos/care';
import { doseText, formatShortDate, medicineTitle, useFormatters } from '@/format';
import { useSettingsStore } from '@/state/settings-store';
import { strings } from '@/strings';
import { icons, medicineTypeIcons, useAppTheme } from '@/theme';

function CardTitle({ children, right }: { children: string; right?: string }) {
  return (
    <View style={styles.row}>
      <AppText variant="label-md" style={styles.flex}>
        {children}
      </AppText>
      {right ? (
        <AppText variant="body-md" tone="variant">
          {right}
        </AppText>
      ) : null}
    </View>
  );
}

function StockSheet({ medicine, onDismiss }: { medicine: Medicine; onDismiss: () => void }) {
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const save = () => {
    const qty = parseAmount(value);
    if (qty == null) {
      setError(strings.form.stockInvalid);
      return;
    }
    setStockCount(medicine.id, qty);
    onDismiss();
  };
  return (
    <Sheet
      visible
      onDismiss={onDismiss}
      title={strings.medicine.stockSheetTitle}
      footer={<AppButton label={strings.common.save} onPress={save} fullWidth />}>
      <TextField
        label={strings.form.stockNow}
        value={value}
        onChangeText={setValue}
        keyboardType="decimal-pad"
        error={error}
        autoFocus
      />
    </Sheet>
  );
}

export default function MedicineDetailScreen() {
  const router = useRouter();
  const theme = useAppTheme();
  const f = useFormatters();
  const { id } = useLocalSearchParams<{ id: string }>();
  const medicine = useMedicine(id);
  const slots = useSlots().filter((s) => s.medicineId === id);
  const slotTimes = useSlotTimes();
  const totals = useStockTotals().get(id);
  const prices = usePrices(id);
  const pharmacies = usePharmacies();
  const lowDays = useSettingsStore((s) => s.settings.lowStockDays);
  const [menu, setMenu] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [priceSheet, setPriceSheet] = useState<{ entry: PriceEntry | null } | null>(null);
  const [stockSheet, setStockSheet] = useState(false);
  const prescription = usePrescriptions(medicine?.profileId ?? '').find(
    (p) => p.id === medicine?.prescriptionId,
  );
  const sourceDoctor = useDoctors(medicine?.profileId ?? '').find(
    (d) => d.id === prescription?.doctorId,
  );

  if (!medicine || medicine.deletedAt != null) {
    return (
      <Screen back padBottomInset>
        <EmptyState icon={icons.missed} title={strings.medicine.notFound} hint="" />
      </Screen>
    );
  }

  const today = todayLocal();
  const course = { startDate: medicine.courseStartDate, days: medicine.courseDays };
  const end = courseEndDate(course);
  const fixed = { morning: 0, noon: 0, night: 0 };
  for (const s of slots) if (s.slot !== 'custom') fixed[s.slot] = s.amount;
  const perDay = medicine.asNeeded ? 0 : dailyAmount(slots.map((s) => s.amount));

  const tracked = medicine.doseUnit !== 'use' && medicine.stockQty != null;
  const stock = tracked
    ? roundQty(medicine.stockQty! + (totals?.added ?? 0) - (totals?.taken ?? 0))
    : null;
  const received = tracked ? medicine.stockQty! + (totals?.added ?? 0) : 0;
  const days = daysLeft(stock, perDay);
  const level = stockLevel(stock, days, lowDays);

  const pharmacyName = (pid: string | null) => pharmacies.find((p) => p.id === pid)?.name ?? null;
  const latestUnit = prices[0]?.packUnit ?? 'piece';
  const lowest = lowestPriced(prices, latestUnit);
  const latest = prices.slice(0, 3);
  const rows = lowest && !latest.includes(lowest) ? [lowest, ...latest] : latest;

  let courseLine: string;
  let courseFraction: number | null = null;
  if (today < medicine.courseStartDate) {
    courseLine = strings.medicine.courseStarts(formatShortDate(medicine.courseStartDate));
  } else if (end == null) {
    courseLine = strings.medicine.courseOngoingSince(formatShortDate(medicine.courseStartDate));
  } else if (isCourseFinished(course, today)) {
    courseLine = strings.medicine.courseFinished(formatShortDate(end));
    courseFraction = 1;
  } else {
    const day = courseDay(course, today);
    courseLine = strings.medicine.courseProgress(day, medicine.courseDays!, formatShortDate(end));
    courseFraction = day / medicine.courseDays!;
  }

  const unitWord = (amount: number) => doseText(medicine.type, medicine.doseUnit, amount);

  return (
    <Screen
      back
      padBottomInset
      actions={
        <Menu
          visible={menu}
          onDismiss={() => setMenu(false)}
          anchor={
            <IconButton
              icon={icons.dotsVertical}
              accessibilityLabel={strings.common.more}
              onPress={() => setMenu(true)}
            />
          }
          contentStyle={{ backgroundColor: theme.colors.surfaceRaised }}>
          <Menu.Item
            leadingIcon={medicine.pausedAt ? icons.resume : icons.pause}
            title={medicine.pausedAt ? strings.medicine.resume : strings.medicine.pause}
            titleStyle={theme.typography['body-lg']}
            onPress={() => {
              setMenu(false);
              setPaused(medicine.id, medicine.pausedAt == null);
            }}
          />
          <Menu.Item
            leadingIcon={icons.delete}
            title={strings.common.delete}
            titleStyle={[theme.typography['body-lg'], { color: theme.colors.error }]}
            onPress={() => {
              setMenu(false);
              setConfirmDelete(true);
            }}
          />
        </Menu>
      }>
      <View style={{ gap: theme.spacing.md }}>
        <PhotoStrip ownerType="medicine" ownerId={medicine.id} profileId={medicine.profileId} />

        <View style={{ gap: theme.spacing.xs }}>
          <AppText variant="headline-lg" accessibilityRole="header">
            {medicineTitle(medicine)}
          </AppText>
          <View style={[styles.row, { gap: theme.spacing.sm }]}>
            <AppIcon
              name={medicineTypeIcons[medicine.type]}
              color={theme.colors.onSurfaceVariant}
            />
            <AppText variant="body-md" tone="variant">
              {[strings.medicineTypes[medicine.type], medicine.strength]
                .filter(Boolean)
                .join(' · ')}
            </AppText>
          </View>
        </View>

        {medicine.pausedAt ? (
          <Banner
            icon={icons.pause}
            title={strings.status.paused}
            body={strings.medicine.paused}
            actionLabel={strings.medicine.resume}
            onAction={() => setPaused(medicine.id, false)}
          />
        ) : null}

        <Card style={{ gap: theme.spacing.sm }}>
          <CardTitle>{strings.medicine.schedule}</CardTitle>
          {medicine.asNeeded ? (
            <AppText variant="body-lg">
              {`${strings.medicine.asNeededSchedule} · ${unitWord(medicine.asNeededAmount)}`}
            </AppText>
          ) : (
            <>
              <AppText variant="number-md">
                {`${medicine.timesPerDay != null ? strings.medicines.timesADay(slots.length) : formatPattern(fixed)} · ${strings.meal[medicine.mealTiming]}`}
              </AppText>
              {slots
                .map((s) => ({
                  id: s.id,
                  label: s.slot === 'custom' ? '' : strings.slots[s.slot],
                  minute:
                    s.slot === 'custom'
                      ? (s.minuteOfDay ?? 0)
                      : slotMinute(slotTimes, medicine.profileId, s.slot),
                  amount: s.amount,
                }))
                .sort((x, y) => x.minute - y.minute)
                .map((line) => (
                  <AppText key={line.id} variant="body-md" tone="variant">
                    {`${line.label ? `${line.label} ` : ''}${f.time(line.minute)} · ${unitWord(line.amount)}`}
                  </AppText>
                ))}
            </>
          )}
        </Card>

        <Card style={{ gap: theme.spacing.sm }}>
          <CardTitle>{strings.medicine.course}</CardTitle>
          <AppText variant="body-md" tone="variant">
            {courseLine}
          </AppText>
          {courseFraction != null ? <Meter fraction={courseFraction} /> : null}
        </Card>

        {medicine.doseUnit !== 'use' ? (
          <Card style={{ gap: theme.spacing.sm }}>
            <CardTitle
              right={
                stock != null
                  ? strings.medicine.stockLeft(formatAmount(stock), days)
                  : strings.medicine.stockNotTracked
              }>
              {strings.medicine.stock}
            </CardTitle>
            {stock != null ? (
              <Meter fraction={received > 0 ? stock / received : 0} level={level} />
            ) : null}
            {level === 'low' ? (
              <StatusChip kind="due" icon={icons.stock} label={strings.status.lowStock} />
            ) : null}
            {level === 'empty' ? (
              <StatusChip kind="missed" icon={icons.stock} label={strings.status.outOfStock} />
            ) : null}
            <AppButton
              variant="text"
              icon={icons.stock}
              label={strings.medicine.updateStock}
              onPress={() => setStockSheet(true)}
            />
          </Card>
        ) : null}

        <Card style={{ gap: theme.spacing.xs }}>
          <CardTitle>{strings.medicine.prices}</CardTitle>
          {rows.length ? (
            rows.map((entry, i) => (
              <PriceRow
                key={entry.id}
                entry={entry}
                pharmacyName={pharmacyName(entry.pharmacyId)}
                lowest={prices.length > 1 && entry.id === lowest?.id}
                onPress={() => setPriceSheet({ entry })}
                divider={i < rows.length - 1}
              />
            ))
          ) : (
            <AppText variant="body-md" tone="variant">
              {strings.medicine.noPrices}
            </AppText>
          )}
          <View style={[styles.row, styles.between]}>
            {prices.length > rows.length ? (
              <AppButton
                variant="text"
                label={strings.medicine.seeAll}
                onPress={() =>
                  router.push({ pathname: '/medicine/prices/[id]', params: { id: medicine.id } })
                }
              />
            ) : (
              <View />
            )}
            <AppButton
              variant="text"
              icon={icons.add}
              label={strings.medicine.addPrice}
              onPress={() => setPriceSheet({ entry: null })}
            />
          </View>
        </Card>

        {prescription ? (
          <Card style={{ gap: theme.spacing.sm }}>
            <CardTitle>{strings.prescriptions.fromPrescription}</CardTitle>
            <ListRow
              icon={icons.prescription}
              title={strings.prescriptions.source(prescription.title, sourceDoctor?.name ?? null)}
              subtitle={strings.prescriptions.issued(formatShortDate(prescription.issuedOn))}
              onPress={() =>
                router.push({
                  pathname: '/prescription/[id]',
                  params: { id: prescription.id, profileId: prescription.profileId },
                })
              }
            />
          </Card>
        ) : null}

        {medicine.notes ? (
          <Card style={{ gap: theme.spacing.sm }}>
            <CardTitle>{strings.medicine.notes}</CardTitle>
            <AppText variant="body-lg">{medicine.notes}</AppText>
          </Card>
        ) : null}

        <AppButton
          variant="secondary"
          icon={icons.edit}
          label={strings.common.edit}
          onPress={() =>
            router.push({ pathname: '/medicine/edit/[id]', params: { id: medicine.id } })
          }
        />
      </View>

      <PriceSheet
        visible={priceSheet != null}
        onDismiss={() => setPriceSheet(null)}
        medicine={medicine}
        entry={priceSheet?.entry}
      />
      {stockSheet ? (
        <StockSheet medicine={medicine} onDismiss={() => setStockSheet(false)} />
      ) : null}
      <ConfirmDialog
        visible={confirmDelete}
        title={strings.medicine.deleteTitle(medicine.name)}
        body={strings.medicine.deleteBody}
        confirmLabel={strings.common.delete}
        destructive
        onDismiss={() => setConfirmDelete(false)}
        onConfirm={() => {
          setConfirmDelete(false);
          deleteMedicine(medicine.id);
          router.back();
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  between: { justifyContent: 'space-between' },
  flex: { flex: 1 },
});

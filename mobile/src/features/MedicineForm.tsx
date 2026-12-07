import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppButton } from '@/components/AppButton';
import { AppText } from '@/components/AppText';
import { ChipRow, ChoiceTile, FilterChip, TileGrid } from '@/components/Chips';
import { DateField, FormSection, pickTime, SwitchRow, TimeField } from '@/components/Fields';
import { IconButton } from '@/components/IconButton';
import { DraftPhotoStrip, PhotoStrip } from '@/components/PhotoStrip';
import { Screen } from '@/components/Screen';
import { Stepper } from '@/components/Stepper';
import { TextField } from '@/components/TextField';
import {
  DAY_SLOTS,
  DEFAULT_DOSE_UNIT,
  MEAL_TIMINGS,
  MEDICINE_TYPES,
  type DaySlot,
  type MealTiming,
  type MedicineType,
} from '@/domain/constants';
import { todayLocal } from '@/domain/dates';
import {
  evenlySpacedTimes,
  formatAmount,
  formatPattern,
  MAX_TIMES_PER_DAY,
  MIN_TIMES_PER_DAY,
  parseAmount,
  stepAmount,
} from '@/domain/dose';
import { latinDigits } from '@/domain/text';
import { useDevicePrefs, useProfiles, type Medicine, type MedicineSlot } from '@/db/queries';
import { usePrescriptions } from '@/db/repos/care';
import { saveMedicine } from '@/db/repos/medicines';
import { savePhoto, type PickedPhoto } from '@/features/photos';
import { requestNotifications } from '@/features/reminders';
import { doseUnitWord, useFormatters } from '@/format';
import { showSnackbar } from '@/state/ui-store';
import { strings } from '@/strings';
import { icons, medicineTypeIcons, useAppTheme } from '@/theme';

type CustomRow = { key: string; id?: string; minuteOfDay: number; amount: number };
type ScheduleMode = 'slots' | 'times' | 'asNeeded';
const SCHEDULE_MODES: readonly ScheduleMode[] = ['slots', 'times', 'asNeeded'];
const DEFAULT_TIMES = 4;
const DEFAULT_FIRST_MINUTE = 8 * 60;

type MedicineFormProps = {
  /** Editing: the medicine with its live slots and current stock. */
  existing?: { medicine: Medicine; slots: MedicineSlot[]; stock: number | null };
  defaultProfileId?: string;
  defaultPrescriptionId?: string;
};

let rowKey = 0;

/** Fresh rows for "Times a day", keeping the amounts already set for each position. */
function spacedRows(count: number, first: number, old: CustomRow[]): CustomRow[] {
  return evenlySpacedTimes(count, first).map((minuteOfDay, i) => ({
    key: old[i]?.key ?? `c${rowKey++}`,
    id: old[i]?.id,
    minuteOfDay,
    amount: old[i]?.amount ?? 0,
  }));
}

export function MedicineForm({
  existing,
  defaultProfileId,
  defaultPrescriptionId,
}: MedicineFormProps) {
  const router = useRouter();
  const theme = useAppTheme();
  const f = useFormatters();
  const profiles = useProfiles();
  const prefs = useDevicePrefs();
  const med = existing?.medicine;

  const initialFixed = { morning: 0, noon: 0, night: 0 };
  for (const s of existing?.slots ?? []) {
    if (s.slot !== 'custom') initialFixed[s.slot] = s.amount;
  }
  const initialStock = existing?.stock != null ? formatAmount(existing.stock) : '';

  const [profileId, setProfileId] = useState(
    med?.profileId ?? defaultProfileId ?? profiles[0]?.id ?? '',
  );
  const [photos, setPhotos] = useState<PickedPhoto[]>([]);
  const [name, setName] = useState(med?.name ?? '');
  const [type, setType] = useState<MedicineType>(med?.type ?? 'tablet');
  const [strength, setStrength] = useState(med?.strength ?? '');
  const [fixed, setFixed] = useState<Record<DaySlot, number>>(initialFixed);
  const savedCustom: CustomRow[] = (existing?.slots ?? [])
    .filter((s) => s.slot === 'custom')
    .map((s) => ({
      key: `c${rowKey++}`,
      id: s.id,
      minuteOfDay: s.minuteOfDay ?? 0,
      amount: s.amount,
    }));
  const savedMode: ScheduleMode = med?.asNeeded
    ? 'asNeeded'
    : med?.timesPerDay != null
      ? 'times'
      : 'slots';
  const [mode, setMode] = useState<ScheduleMode>(savedMode);
  const asNeeded = mode === 'asNeeded';
  // Extra times next to morning / noon / night.
  const [custom, setCustom] = useState<CustomRow[]>(savedMode === 'slots' ? savedCustom : []);
  const [timesCount, setTimesCount] = useState(med?.timesPerDay ?? DEFAULT_TIMES);
  const [firstMinute, setFirstMinute] = useState(
    savedMode === 'times'
      ? (savedCustom[0]?.minuteOfDay ?? DEFAULT_FIRST_MINUTE)
      : DEFAULT_FIRST_MINUTE,
  );
  const [timesRows, setTimesRows] = useState<CustomRow[]>(() =>
    savedMode === 'times' ? savedCustom : spacedRows(DEFAULT_TIMES, DEFAULT_FIRST_MINUTE, []),
  );
  const [asNeededAmount, setAsNeededAmount] = useState(med?.asNeededAmount ?? 1);
  const [meal, setMeal] = useState<MealTiming>(med?.mealTiming ?? 'any');
  const [startDate, setStartDate] = useState(med?.courseStartDate ?? todayLocal());
  const [ongoing, setOngoing] = useState(med ? med.courseDays == null : true);
  const [days, setDays] = useState(med?.courseDays != null ? String(med.courseDays) : '');
  const [stock, setStock] = useState(initialStock);
  const [notes, setNotes] = useState(med?.notes ?? '');
  const [prescriptionId, setPrescriptionId] = useState<string | null>(
    med?.prescriptionId ?? defaultPrescriptionId ?? null,
  );
  const prescriptionList = usePrescriptions(profileId).filter(
    (p) => p.status === 'active' || p.id === prescriptionId,
  );
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [saving, setSaving] = useState(false);

  const unit = DEFAULT_DOSE_UNIT[type];
  const unitWord = doseUnitWord(type, unit);

  const save = async () => {
    const dayCount = Number(latinDigits(days.trim()));
    const stockValue = stock.trim() ? parseAmount(stock) : null;
    const hasDose =
      mode === 'asNeeded' ||
      (mode === 'times'
        ? timesRows.some((r) => r.amount > 0)
        : DAY_SLOTS.some((s) => fixed[s] > 0) || custom.some((c) => c.amount > 0));
    const next = {
      name: name.trim() ? undefined : strings.form.nameRequired,
      pattern: hasDose ? undefined : strings.form.patternRequired,
      days:
        ongoing || (Number.isInteger(dayCount) && dayCount >= 1)
          ? undefined
          : strings.form.daysInvalid,
      stock: !stock.trim() || stockValue != null ? undefined : strings.form.stockInvalid,
    };
    setErrors(next);
    if (Object.values(next).some(Boolean) || !profileId) return;

    setSaving(true);
    try {
      const stockChanged = stock.trim() !== initialStock;
      const id = saveMedicine(
        {
          profileId,
          name,
          type,
          strength: strength || null,
          notes: notes || null,
          doseUnit: unit,
          mealTiming: meal,
          asNeeded,
          asNeededAmount,
          courseStartDate: startDate,
          courseDays: ongoing ? null : dayCount,
          fixed: mode === 'slots' ? fixed : { morning: 0, noon: 0, night: 0 },
          custom: (mode === 'times' ? timesRows : custom).map(
            ({ id: slotId, minuteOfDay, amount }) => ({ id: slotId, minuteOfDay, amount }),
          ),
          timesPerDay: mode === 'times' ? timesRows.length : null,
          stockQty: unit === 'use' ? null : stockChanged ? stockValue : undefined,
          prescriptionId:
            prescriptionId && prescriptionList.some((p) => p.id === prescriptionId)
              ? prescriptionId
              : null,
        },
        med?.id,
      );
      for (const picked of photos) {
        await savePhoto({ picked, ownerType: 'medicine', ownerId: id, profileId });
      }
      // First good moment to ask: there is now something to remind about.
      if (!asNeeded && prefs.get(profileId)?.remindOnDevice) void requestNotifications();
      showSnackbar(strings.form.saved);
      if (med) router.back();
      else router.replace({ pathname: '/medicine/[id]', params: { id } });
    } catch {
      setSaving(false);
    }
  };

  const respace = (count: number, first: number) => {
    setTimesCount(count);
    setFirstMinute(first);
    setTimesRows((old) => spacedRows(count, first, old));
  };

  const timeRow = (row: CustomRow, setRows: typeof setCustom, removable: boolean) => (
    <View key={row.key} style={[styles.row, styles.middle, { gap: theme.spacing.xs }]}>
      <AppButton
        variant="secondary"
        icon={icons.time}
        label={f.time(row.minuteOfDay)}
        onPress={() =>
          pickTime(row.minuteOfDay, f.h24, (minuteOfDay) =>
            setRows((rows) => rows.map((r) => (r.key === row.key ? { ...r, minuteOfDay } : r))),
          )
        }
      />
      <IconButton
        icon={icons.minus}
        accessibilityLabel={strings.a11y.decrease(f.time(row.minuteOfDay))}
        onPress={() =>
          setRows((rows) =>
            rows.map((r) =>
              r.key === row.key ? { ...r, amount: stepAmount(r.amount, -1, unit) } : r,
            ),
          )
        }
      />
      <AppText variant="number-md">{formatAmount(row.amount)}</AppText>
      <IconButton
        icon={icons.add}
        accessibilityLabel={strings.a11y.increase(f.time(row.minuteOfDay))}
        onPress={() =>
          setRows((rows) =>
            rows.map((r) =>
              r.key === row.key ? { ...r, amount: stepAmount(r.amount, 1, unit) } : r,
            ),
          )
        }
      />
      <View style={styles.flex} />
      {removable ? (
        <IconButton
          icon={icons.remove}
          accessibilityLabel={strings.form.removeTime}
          onPress={() => setRows((rows) => rows.filter((r) => r.key !== row.key))}
        />
      ) : null}
    </View>
  );

  const addCustomTime = () =>
    pickTime(12 * 60, f.h24, (minuteOfDay) =>
      setCustom((rows) => [...rows, { key: `c${rowKey++}`, minuteOfDay, amount: 1 }]),
    );

  return (
    <Screen
      title={med ? strings.form.editTitle : strings.form.newTitle}
      back
      padBottomInset
      footer={
        <AppButton
          label={strings.form.save}
          icon={icons.check}
          onPress={() => void save()}
          disabled={saving}
          fullWidth
        />
      }>
      {!med && profiles.length > 1 ? (
        <FormSection title={strings.form.profile}>
          <ChipRow>
            {profiles.map((p) => (
              <FilterChip
                key={p.id}
                label={p.name}
                avatar={p.avatar}
                selected={profileId === p.id}
                onPress={() => setProfileId(p.id)}
              />
            ))}
          </ChipRow>
        </FormSection>
      ) : null}

      <FormSection title={strings.form.photos}>
        {med ? (
          <PhotoStrip ownerType="medicine" ownerId={med.id} profileId={med.profileId} />
        ) : (
          <DraftPhotoStrip photos={photos} onChange={setPhotos} />
        )}
      </FormSection>

      <FormSection title={strings.form.name}>
        <TextField
          label={strings.form.name}
          value={name}
          onChangeText={setName}
          placeholder={strings.form.namePlaceholder}
          error={errors.name}
          autoFocus={!med}
        />
      </FormSection>

      <FormSection title={strings.form.type}>
        <ChipRow>
          {MEDICINE_TYPES.map((t) => (
            <FilterChip
              key={t}
              icon={medicineTypeIcons[t]}
              label={strings.medicineTypes[t]}
              selected={type === t}
              onPress={() => setType(t)}
            />
          ))}
        </ChipRow>
      </FormSection>

      <FormSection title={strings.form.strength}>
        <TextField
          label={`${strings.form.strength} (${strings.common.optional.toLowerCase()})`}
          value={strength}
          onChangeText={setStrength}
          placeholder={strings.form.strengthPlaceholder}
        />
      </FormSection>

      <FormSection title={strings.form.pattern}>
        <TileGrid>
          {SCHEDULE_MODES.map((m) => (
            <ChoiceTile
              key={m}
              icon={m === 'asNeeded' ? icons.asNeeded : icons.time}
              label={strings.form.modes[m]}
              selected={mode === m}
              onPress={() => setMode(m)}
            />
          ))}
        </TileGrid>
        {mode === 'asNeeded' ? (
          <>
            <AppText variant="body-md" tone="variant">
              {strings.form.asNeededHint}
            </AppText>
            <View style={styles.row}>
              <Stepper
                label={`${strings.form.asNeededAmount} (${unitWord})`}
                value={asNeededAmount}
                unit={unit}
                onChange={setAsNeededAmount}
              />
            </View>
          </>
        ) : null}
        {mode === 'times' ? (
          <>
            <View style={[styles.row, styles.middle, { gap: theme.spacing.xs }]}>
              <AppText variant="label-lg" style={styles.flex}>
                {strings.form.timesCount}
              </AppText>
              <IconButton
                icon={icons.minus}
                accessibilityLabel={strings.a11y.decrease(strings.form.timesCount)}
                disabled={timesCount <= MIN_TIMES_PER_DAY}
                onPress={() => respace(timesCount - 1, firstMinute)}
              />
              <AppText variant="number-md">{String(timesCount)}</AppText>
              <IconButton
                icon={icons.add}
                accessibilityLabel={strings.a11y.increase(strings.form.timesCount)}
                disabled={timesCount >= MAX_TIMES_PER_DAY}
                onPress={() => respace(timesCount + 1, firstMinute)}
              />
            </View>
            <TimeField
              label={strings.form.firstTime}
              minute={firstMinute}
              onChange={(minute) => respace(timesCount, minute)}
            />
            <AppText variant="body-md" tone="variant">
              {strings.form.timesHint(unitWord)}
            </AppText>
            {timesRows.map((row) => timeRow(row, setTimesRows, false))}
          </>
        ) : null}
        {mode === 'slots' ? (
          <>
            <AppText
              variant="number-lg"
              style={styles.center}
              accessibilityLabel={`${strings.form.pattern}: ${formatPattern(fixed)}`}>
              {formatPattern(fixed)}
            </AppText>
            <AppText variant="body-md" tone="variant" style={styles.center}>
              {unitWord}
            </AppText>
            <View style={[styles.row, { gap: theme.spacing.sm }]}>
              {DAY_SLOTS.map((slot) => (
                <Stepper
                  key={slot}
                  label={strings.slots[slot]}
                  value={fixed[slot]}
                  unit={unit}
                  onChange={(v) => setFixed((cur) => ({ ...cur, [slot]: v }))}
                />
              ))}
            </View>
            {custom.map((row) => timeRow(row, setCustom, true))}
            <AppButton
              variant="text"
              icon={icons.add}
              label={strings.form.addTime}
              onPress={addCustomTime}
            />
          </>
        ) : null}
        {errors.pattern ? (
          <AppText variant="body-sm" tone="error">
            {errors.pattern}
          </AppText>
        ) : null}
      </FormSection>

      <FormSection title={strings.form.meal}>
        <TileGrid>
          {MEAL_TIMINGS.map((m) => (
            <ChoiceTile
              key={m}
              icon={m === 'any' ? undefined : icons.meal}
              label={strings.meal[m]}
              selected={meal === m}
              onPress={() => setMeal(m)}
            />
          ))}
        </TileGrid>
      </FormSection>

      <FormSection title={strings.form.course}>
        <DateField label={strings.form.startDate} value={startDate} onChange={setStartDate} />
        <SwitchRow title={strings.form.ongoing} value={ongoing} onValueChange={setOngoing} />
        {!ongoing ? (
          <TextField
            label={strings.form.days}
            value={days}
            onChangeText={setDays}
            keyboardType="number-pad"
            error={errors.days}
          />
        ) : null}
      </FormSection>

      {unit !== 'use' ? (
        <FormSection title={strings.form.stock}>
          <TextField
            label={`${strings.form.stockNow} (${unitWord})`}
            value={stock}
            onChangeText={setStock}
            keyboardType="decimal-pad"
            helper={strings.form.stockHint}
            error={errors.stock}
          />
        </FormSection>
      ) : null}

      {prescriptionList.length ? (
        <FormSection title={strings.prescriptions.fromPrescription}>
          <ChipRow>
            {prescriptionList.map((p) => (
              <FilterChip
                key={p.id}
                label={p.title}
                icon={icons.prescription}
                selected={prescriptionId === p.id}
                onPress={() => setPrescriptionId(p.id)}
              />
            ))}
            <FilterChip
              label={strings.prescriptions.linkNone}
              selected={prescriptionId == null}
              onPress={() => setPrescriptionId(null)}
            />
          </ChipRow>
        </FormSection>
      ) : null}

      <FormSection title={strings.form.notes}>
        <TextField label={strings.form.notes} value={notes} onChangeText={setNotes} multiline />
      </FormSection>
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row' },
  middle: { alignItems: 'center' },
  center: { textAlign: 'center' },
  flex: { flex: 1 },
});

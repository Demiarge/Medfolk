import * as Location from 'expo-location';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { PACK_UNITS, type DoseUnit, type PackUnit } from '@/domain/constants';
import { todayLocal } from '@/domain/dates';
import { formatAmount, parseAmount, roundQty } from '@/domain/dose';
import { discountPercent, parseMoney } from '@/domain/money';
import { normalizeName } from '@/domain/text';
import { usePharmacies, type Medicine, type PriceEntry } from '@/db/queries';
import { deletePrice, savePrice } from '@/db/repos/prices';
import { doseText, useFormatters } from '@/format';
import { useSettingsStore } from '@/state/settings-store';
import { showSnackbar } from '@/state/ui-store';
import { strings } from '@/strings';
import { icons, useAppTheme } from '@/theme';

import { AppButton } from './AppButton';
import { AppText } from './AppText';
import { Card } from './Card';
import { ChipRow, FilterChip } from './Chips';
import { ConfirmDialog } from './ConfirmDialog';
import { DateField, SwitchRow } from './Fields';
import { IconButton } from './IconButton';
import { Sheet } from './Sheet';
import { TextField } from './TextField';

/** Pack units that convert straight into the medicine's dose unit. */
const STOCK_UNIT: Partial<Record<PackUnit, DoseUnit>> = { piece: 'piece', ml: 'ml' };

const money = (minor: number | null) =>
  minor == null ? '' : minor % 100 === 0 ? String(minor / 100) : (minor / 100).toFixed(2);

type PriceSheetProps = {
  visible: boolean;
  onDismiss: () => void;
  medicine: Medicine;
  /** Editing an existing entry; otherwise a new one. */
  entry?: PriceEntry | null;
};

export function PriceSheet(props: PriceSheetProps) {
  // Remount per open so the form starts from the entry each time.
  if (!props.visible) return null;
  return <PriceForm {...props} />;
}

function PriceForm({ visible, onDismiss, medicine, entry }: PriceSheetProps) {
  const theme = useAppTheme();
  const f = useFormatters();
  const currency = useSettingsStore((s) => s.settings.currency);
  const pharmacies = usePharmacies();
  const initialPharmacy = pharmacies.find((p) => p.id === entry?.pharmacyId)?.name ?? '';

  const [packSize, setPackSize] = useState(entry ? formatAmount(entry.packSize) : '');
  const [packUnit, setPackUnit] = useState<PackUnit>(
    entry?.packUnit ?? (medicine.doseUnit === 'ml' ? 'ml' : 'piece'),
  );
  const [paid, setPaid] = useState(money(entry?.pricePaidMinor ?? null));
  const [printed, setPrinted] = useState(money(entry?.printedPriceMinor ?? null));
  const [packs, setPacks] = useState(entry?.packsBought ?? 1);
  const [pharmacy, setPharmacy] = useState(initialPharmacy);
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(
    entry?.latitude != null && entry.longitude != null
      ? { lat: entry.latitude, lng: entry.longitude }
      : null,
  );
  const [date, setDate] = useState(entry?.purchasedOn ?? todayLocal());
  const [note, setNote] = useState(entry?.note ?? '');
  const [addStock, setAddStock] = useState(entry ? entry.stockAdded > 0 : true);
  const [errors, setErrors] = useState<{ size?: string; paid?: string }>({});
  const [locating, setLocating] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const size = parseAmount(packSize);
  const paidMinor = parseMoney(paid);
  const printedMinor = printed.trim() ? parseMoney(printed) : null;
  const pct = paidMinor != null ? discountPercent(printedMinor, paidMinor) : null;
  const stockUnit = STOCK_UNIT[packUnit];
  const canStock = stockUnit != null && stockUnit === medicine.doseUnit && packs > 0;
  const stockAmount = canStock && size ? roundQty(size * packs) : 0;

  const typed = normalizeName(pharmacy).toLocaleLowerCase();
  const suggestions = pharmacies
    .filter((p) => p.name.toLocaleLowerCase() !== typed)
    .filter((p) => !typed || p.name.toLocaleLowerCase().includes(typed))
    .slice(0, 4);

  const locate = async () => {
    setLocating(true);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) {
        showSnackbar(strings.prices.locationDenied);
        return;
      }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      setCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
    } finally {
      setLocating(false);
    }
  };

  const save = () => {
    const next = {
      size: size && size > 0 ? undefined : strings.prices.sizeInvalid,
      paid: paidMinor != null ? undefined : strings.prices.paidInvalid,
    };
    setErrors(next);
    if (next.size || next.paid || !size || paidMinor == null) return;
    savePrice(
      {
        medicineId: medicine.id,
        profileId: medicine.profileId,
        packSize: size,
        packUnit,
        pricePaidMinor: paidMinor,
        printedPriceMinor: printedMinor,
        currency: entry?.currency ?? currency,
        packsBought: packs,
        pharmacyName: pharmacy.trim() || null,
        latitude: coords?.lat ?? null,
        longitude: coords?.lng ?? null,
        purchasedOn: date,
        note: note.trim() || null,
        stockAdded: canStock && addStock ? stockAmount : 0,
      },
      entry?.id,
    );
    onDismiss();
  };

  return (
    <Sheet
      visible={visible}
      onDismiss={onDismiss}
      title={entry ? strings.prices.editTitle : strings.prices.addTitle}
      footer={
        <View style={{ gap: theme.spacing.sm }}>
          <AppButton label={strings.common.save} onPress={save} fullWidth />
          {entry ? (
            <AppButton
              variant="destructive"
              label={strings.common.delete}
              onPress={() => setConfirmDelete(true)}
            />
          ) : null}
        </View>
      }>
      <TextField
        label={strings.prices.packSize}
        value={packSize}
        onChangeText={setPackSize}
        keyboardType="decimal-pad"
        error={errors.size}
        autoFocus={!entry}
      />
      <ChipRow>
        {PACK_UNITS.map((u) => (
          <FilterChip
            key={u}
            label={strings.packUnitNames[u]}
            selected={packUnit === u}
            onPress={() => setPackUnit(u)}
          />
        ))}
      </ChipRow>
      <TextField
        label={strings.prices.paid}
        value={paid}
        onChangeText={setPaid}
        keyboardType="decimal-pad"
        prefix={f.symbol}
        error={errors.paid}
      />
      <TextField
        label={`${strings.prices.printed} (${strings.common.optional.toLowerCase()})`}
        value={printed}
        onChangeText={setPrinted}
        keyboardType="decimal-pad"
        prefix={f.symbol}
      />

      {size && paidMinor != null ? (
        <Card style={{ gap: theme.spacing.xs }}>
          <AppText variant="number-md">
            {`${f.unitPrice(paidMinor, size)} ${strings.perUnit[packUnit]}`}
          </AppText>
          {pct != null && pct > 0 ? (
            <AppText variant="label-md" tone="success">
              {strings.prices.offPrinted(pct.toFixed(1))}
            </AppText>
          ) : null}
        </Card>
      ) : null}

      <View style={{ gap: theme.spacing.xs }}>
        <AppText variant="label-md" tone="variant">
          {strings.prices.packs}
        </AppText>
        <View style={[styles.row, { gap: theme.spacing.sm }]}>
          <IconButton
            icon={icons.minus}
            accessibilityLabel={strings.a11y.decrease(strings.prices.packs)}
            onPress={() => setPacks(Math.max(0, packs - 1))}
            disabled={packs <= 0}
          />
          <AppText variant="number-lg" accessibilityLiveRegion="polite">
            {String(packs)}
          </AppText>
          <IconButton
            icon={icons.add}
            accessibilityLabel={strings.a11y.increase(strings.prices.packs)}
            onPress={() => setPacks(packs + 1)}
          />
        </View>
        <AppText variant="body-sm" tone="variant">
          {strings.prices.packsHint}
        </AppText>
      </View>

      {canStock && stockAmount > 0 ? (
        <SwitchRow
          icon={icons.stock}
          title={strings.prices.addToStock(doseText(medicine.type, medicine.doseUnit, stockAmount))}
          value={addStock}
          onValueChange={setAddStock}
        />
      ) : null}

      <TextField
        label={`${strings.prices.pharmacy} (${strings.common.optional.toLowerCase()})`}
        value={pharmacy}
        onChangeText={setPharmacy}
      />
      {suggestions.length ? (
        <ChipRow>
          {suggestions.map((p) => (
            <FilterChip
              key={p.id}
              icon={icons.pharmacy}
              label={p.name}
              selected={false}
              onPress={() => setPharmacy(p.name)}
            />
          ))}
        </ChipRow>
      ) : null}

      {coords ? (
        <View style={[styles.row, { gap: theme.spacing.sm }]}>
          <AppText variant="body-md" tone="success" style={styles.flex}>
            {`${strings.prices.locationSaved} (${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)})`}
          </AppText>
          <IconButton
            icon={icons.close}
            accessibilityLabel={strings.prices.removeLocation}
            onPress={() => setCoords(null)}
          />
        </View>
      ) : (
        <AppButton
          variant="secondary"
          icon={icons.location}
          label={strings.prices.useLocation}
          onPress={() => void locate()}
          disabled={locating}
        />
      )}

      <DateField label={strings.prices.date} value={date} onChange={setDate} />
      <TextField label={strings.prices.note} value={note} onChangeText={setNote} multiline />

      <ConfirmDialog
        visible={confirmDelete}
        title={strings.prices.deleteTitle}
        body={strings.prices.deleteBody}
        confirmLabel={strings.common.delete}
        destructive
        onDismiss={() => setConfirmDelete(false)}
        onConfirm={() => {
          if (entry) deletePrice(entry.id);
          setConfirmDelete(false);
          onDismiss();
        }}
      />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1 },
});

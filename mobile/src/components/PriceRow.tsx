import { Pressable, StyleSheet, View } from 'react-native';

import { discountPercent } from '@/domain/money';
import type { PriceEntry } from '@/db/queries';
import { formatShortDate, packText, useFormatters } from '@/format';
import { strings } from '@/strings';
import { icons, useAppTheme } from '@/theme';

import { AppText } from './AppText';
import { StatusChip } from './StatusChip';

type PriceRowProps = {
  entry: PriceEntry;
  pharmacyName: string | null;
  lowest: boolean;
  onPress: () => void;
  divider?: boolean;
};

export function PriceRow({ entry, pharmacyName, lowest, onPress, divider }: PriceRowProps) {
  const theme = useAppTheme();
  const f = useFormatters();
  const pack = strings.prices.forPack(
    f.money(entry.pricePaidMinor, entry.currency),
    packText(entry.packSize, entry.packUnit),
  );
  const each = `${f.unitPrice(entry.pricePaidMinor, entry.packSize, entry.currency)} ${strings.perUnit[entry.packUnit]}`;
  const pct = discountPercent(entry.printedPriceMinor, entry.pricePaidMinor);
  const place = pharmacyName ?? strings.prices.noPharmacy;
  const date = formatShortDate(entry.purchasedOn);

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={[
        pack,
        each,
        place,
        date,
        pct != null && pct > 0 ? strings.prices.off(pct.toFixed(1)) : '',
        lowest ? strings.status.lowest : '',
      ]
        .filter(Boolean)
        .join(', ')}
      android_ripple={{ color: theme.colors.ripple }}
      style={{
        minHeight: theme.sizes.priceRow,
        paddingVertical: theme.spacing.md,
        gap: theme.spacing.xs,
        borderBottomWidth: divider ? theme.sizes.stroke : 0,
        borderBottomColor: theme.colors.outlineVariant,
      }}>
      <View style={[styles.row, { gap: theme.spacing.sm }]}>
        <AppText variant="number-md" style={styles.flex}>
          {pack}
        </AppText>
        <AppText variant="body-md" tone="variant" style={styles.tabular}>
          {each}
        </AppText>
      </View>
      <View style={[styles.row, { gap: theme.spacing.sm }]}>
        <AppText variant="body-sm" tone="variant" style={styles.flex}>
          {`${place} · ${date}`}
        </AppText>
        {pct != null && pct > 0 ? (
          <AppText variant="label-md" tone="success" numberOfLines={1}>
            {strings.prices.off(pct.toFixed(1))}
          </AppText>
        ) : null}
      </View>
      {lowest ? (
        <StatusChip kind="taken" icon={icons.lowestPrice} label={strings.status.lowest} />
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1 },
  tabular: { fontVariant: ['tabular-nums'] },
});

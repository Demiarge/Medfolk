import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { AppButton } from '@/components/AppButton';
import { PriceRow } from '@/components/PriceRow';
import { PriceSheet } from '@/components/PriceSheet';
import { Screen } from '@/components/Screen';
import { lowestPriced } from '@/domain/money';
import { useMedicine, usePharmacies, usePrices, type PriceEntry } from '@/db/queries';
import { medicineTitle } from '@/format';
import { strings } from '@/strings';
import { icons } from '@/theme';

export default function PriceHistoryScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const medicine = useMedicine(id);
  const prices = usePrices(id);
  const pharmacies = usePharmacies();
  const [sheet, setSheet] = useState<{ entry: PriceEntry | null } | null>(null);
  const lowest = lowestPriced(prices, prices[0]?.packUnit ?? 'piece');

  return (
    <Screen
      title={strings.prices.title}
      subtitle={medicine ? medicineTitle(medicine) : undefined}
      back
      padBottomInset
      footer={
        medicine ? (
          <AppButton
            icon={icons.add}
            label={strings.medicine.addPrice}
            onPress={() => setSheet({ entry: null })}
            fullWidth
          />
        ) : undefined
      }>
      {prices.map((entry, i) => (
        <PriceRow
          key={entry.id}
          entry={entry}
          pharmacyName={pharmacies.find((p) => p.id === entry.pharmacyId)?.name ?? null}
          lowest={prices.length > 1 && entry.id === lowest?.id}
          onPress={() => setSheet({ entry })}
          divider={i < prices.length - 1}
        />
      ))}
      {medicine ? (
        <PriceSheet
          visible={sheet != null}
          onDismiss={() => setSheet(null)}
          medicine={medicine}
          entry={sheet?.entry}
        />
      ) : null}
    </Screen>
  );
}

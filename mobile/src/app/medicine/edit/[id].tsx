import { useLocalSearchParams } from 'expo-router';

import { EmptyState } from '@/components/EmptyState';
import { Screen } from '@/components/Screen';
import { useMedicine, useSlots, useStockTotals } from '@/db/queries';
import { MedicineForm } from '@/features/MedicineForm';
import { strings } from '@/strings';
import { icons } from '@/theme';

export default function EditMedicineScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const medicine = useMedicine(id);
  const slots = useSlots().filter((s) => s.medicineId === id);
  const totals = useStockTotals().get(id);

  if (!medicine || medicine.deletedAt != null) {
    return (
      <Screen back>
        <EmptyState icon={icons.missed} title={strings.medicine.notFound} hint="" />
      </Screen>
    );
  }
  const stock =
    medicine.stockQty == null
      ? null
      : medicine.stockQty + (totals?.added ?? 0) - (totals?.taken ?? 0);
  return <MedicineForm existing={{ medicine, slots, stock }} />;
}

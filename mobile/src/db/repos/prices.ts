import { eq } from 'drizzle-orm';
import { randomUUID } from 'expo-crypto';

import type { PackUnit } from '@/domain/constants';
import { normalizeName, pharmacyId } from '@/domain/text';

import { medicines, pharmacies, priceEntries } from '../schema';
import { write, type Writer } from '../write';

export type PriceInput = {
  medicineId: string;
  profileId: string;
  packSize: number;
  packUnit: PackUnit;
  pricePaidMinor: number;
  printedPriceMinor: number | null;
  currency: string;
  packsBought: number;
  pharmacyName: string | null;
  latitude: number | null;
  longitude: number | null;
  purchasedOn: string;
  note: string | null;
  stockAdded: number;
};

function upsertPharmacy(w: Writer, name: string, lat: number | null, lng: number | null): string {
  const id = pharmacyId(name);
  const m = w.created();
  const location = lat != null && lng != null ? { latitude: lat, longitude: lng } : {};
  w.tx
    .insert(pharmacies)
    .values({ id, name: normalizeName(name), ...location, ...m })
    .onConflictDoUpdate({
      target: pharmacies.id,
      set: {
        ...location,
        updatedAt: m.updatedAt,
        updatedBy: m.updatedBy,
        localSeq: m.localSeq,
        deletedAt: null,
      },
    })
    .run();
  return id;
}

export function savePrice(input: PriceInput, existingId?: string): string {
  const id = existingId ?? randomUUID();
  write((w) => {
    const name = input.pharmacyName?.trim();
    const pharmacy = name ? upsertPharmacy(w, name, input.latitude, input.longitude) : null;
    const fields = {
      packSize: input.packSize,
      packUnit: input.packUnit,
      pricePaidMinor: input.pricePaidMinor,
      printedPriceMinor: input.printedPriceMinor,
      currency: input.currency,
      packsBought: input.packsBought,
      pharmacyId: pharmacy,
      latitude: input.latitude,
      longitude: input.longitude,
      purchasedOn: input.purchasedOn,
      note: input.note?.trim() || null,
      stockAdded: input.stockAdded,
    };

    if (existingId) {
      w.tx
        .update(priceEntries)
        .set({ ...fields, ...w.meta() })
        .where(eq(priceEntries.id, id))
        .run();
      return;
    }

    if (input.stockAdded > 0) {
      // First stock-adding purchase starts tracking from zero, counted just before it.
      const med = w.tx
        .select({ stockQty: medicines.stockQty })
        .from(medicines)
        .where(eq(medicines.id, input.medicineId))
        .get();
      if (med && med.stockQty == null) {
        w.tx
          .update(medicines)
          .set({ stockQty: 0, stockCountedAt: w.now - 1, ...w.meta() })
          .where(eq(medicines.id, input.medicineId))
          .run();
      }
    }
    w.tx
      .insert(priceEntries)
      .values({
        id,
        medicineId: input.medicineId,
        profileId: input.profileId,
        ...fields,
        ...w.created(),
      })
      .run();
  });
  return id;
}

export function deletePrice(id: string) {
  write((w) => {
    w.tx.update(priceEntries).set(w.deleted()).where(eq(priceEntries.id, id)).run();
  });
}

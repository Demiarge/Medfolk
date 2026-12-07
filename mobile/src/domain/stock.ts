import { roundQty } from './dose';

export type StockBase = { qty: number | null; countedAt: number | null };
export type StockPurchase = { stockAdded: number; createdAt: number; deletedAt: number | null };
export type StockTaken = {
  amount: number;
  takenAt: number | null;
  status: string;
  deletedAt: number | null;
};

/**
 * Derived, never stored: hand count + purchases after it − doses taken after it.
 * Null when stock isn't tracked.
 */
export function currentStock(
  base: StockBase,
  purchases: readonly StockPurchase[],
  taken: readonly StockTaken[],
): number | null {
  if (base.qty == null) return null;
  const since = base.countedAt ?? 0;
  let stock = base.qty;
  for (const p of purchases) {
    if (p.deletedAt == null && p.createdAt > since) stock += p.stockAdded;
  }
  for (const t of taken) {
    if (t.deletedAt == null && t.status === 'taken' && (t.takenAt ?? 0) > since) stock -= t.amount;
  }
  return roundQty(stock);
}

/** What came in since the count; the stock meter is drawn against this. */
export function stockReceived(base: StockBase, purchases: readonly StockPurchase[]): number {
  if (base.qty == null) return 0;
  const since = base.countedAt ?? 0;
  let total = base.qty;
  for (const p of purchases) {
    if (p.deletedAt == null && p.createdAt > since) total += p.stockAdded;
  }
  return roundQty(total);
}

export function daysLeft(stock: number | null, perDay: number): number | null {
  if (stock == null || perDay <= 0) return null;
  return Math.max(0, Math.floor(roundQty(stock / perDay)));
}

export type StockLevel = 'ok' | 'low' | 'empty';

export function stockLevel(
  stock: number | null,
  days: number | null,
  lowDays: number,
): StockLevel | null {
  if (stock == null) return null;
  if (stock <= 0) return 'empty';
  if (days != null && days <= lowDays) return 'low';
  return 'ok';
}

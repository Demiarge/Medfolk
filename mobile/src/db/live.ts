import { getTableName, type Table } from 'drizzle-orm';
import { addDatabaseChangeListener } from 'expo-sqlite';
import { useMemo, useSyncExternalStore } from 'react';

// Drizzle's useLiveQuery renders [] first and loads in an effect, which flashes
// empty states. The expo-sqlite driver is synchronous, so query during render
// and re-run when SQLite reports a change to one of the tables involved.

const versions = new Map<string, number>();
const subscribers = new Set<() => void>();
let pending = false;
let listening = false;

function startListening() {
  if (listening) return;
  listening = true;
  addDatabaseChangeListener(({ tableName }) => {
    versions.set(tableName, (versions.get(tableName) ?? 0) + 1);
    if (pending) return;
    pending = true;
    // A transaction fires one event per row; refresh once.
    setTimeout(() => {
      pending = false;
      for (const notify of subscribers) notify();
    }, 0);
  });
}

function subscribe(notify: () => void) {
  startListening();
  subscribers.add(notify);
  return () => {
    subscribers.delete(notify);
  };
}

export function useTablesVersion(tables: readonly Table[]): string {
  const names = tables.map((t) => getTableName(t));
  return useSyncExternalStore(subscribe, () => names.map((n) => versions.get(n) ?? 0).join('.'));
}

/** `key` must change whenever an input of `run` changes. */
export function useDbQuery<T>(tables: readonly Table[], run: () => T, key: string = ''): T {
  const version = useTablesVersion(tables);
  // run is a fresh closure each render; version + key cover everything it reads
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => run(), [version, key]);
}

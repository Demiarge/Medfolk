import type { Hmac } from './channel';
import type { LineConnection } from './types';

// Deterministic stand-ins for HMAC-SHA256 and SHA-256 (the real ones are native).
export function fnv(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}
export const hmac: Hmac = (key, message) => fnv(`${key}|${message}`);
export const sha = (data: string) => fnv(data);

/** Two linked line connections; delivery is async like a real socket. */
export function wire(): [LineConnection, LineConnection] {
  const make = () => {
    const lines = new Set<(l: string) => void>();
    const closes = new Set<() => void>();
    let closed = false;
    return { lines, closes, closed: () => closed, markClosed: () => (closed = true) };
  };
  const a = make();
  const b = make();
  const end = (self: typeof a, other: typeof a): LineConnection => ({
    send: (line) => {
      if (self.closed()) return;
      queueMicrotask(() => other.lines.forEach((l) => l(line)));
    },
    onLine: (l) => {
      self.lines.add(l);
      return () => self.lines.delete(l);
    },
    onClose: (l) => {
      self.closes.add(l);
      return () => self.closes.delete(l);
    },
    close: () => {
      for (const side of [self, other]) {
        if (side.closed()) continue;
        side.markClosed();
        queueMicrotask(() => side.closes.forEach((l) => l()));
      }
    },
  });
  return [end(a, b), end(b, a)];
}

import Net from '../../modules/medfolk-net';

import type { LineConnection } from './types';

type Handlers = { lines: Set<(l: string) => void>; closes: Set<() => void>; backlog: string[] };

const handlers = new Map<number, Handlers>();
let wired = false;

function entry(id: number): Handlers {
  let h = handlers.get(id);
  if (!h) {
    h = { lines: new Set(), closes: new Set(), backlog: [] };
    handlers.set(id, h);
  }
  return h;
}

function wire() {
  if (wired) return;
  wired = true;
  Net.addListener('onLine', ({ id, line }) => {
    const h = entry(id);
    if (h.lines.size === 0) h.backlog.push(line);
    // Snapshot: a listener may hand the connection on and add a new one, which gets the backlog.
    else [...h.lines].forEach((l) => l(line));
  });
  Net.addListener('onClose', ({ id }) => {
    const h = handlers.get(id);
    handlers.delete(id);
    if (h) [...h.closes].forEach((l) => l());
  });
}

/** Lines that arrive before the first listener are kept and replayed to it. */
export function lineConnection(id: number): LineConnection & { unshift(line: string): void } {
  wire();
  const h = entry(id);
  return {
    send: (line) => {
      Net.send(id, line);
    },
    onLine(listener) {
      h.lines.add(listener);
      const queued = h.backlog.splice(0);
      queued.forEach((l) => listener(l));
      return () => h.lines.delete(listener);
    },
    onClose(listener) {
      h.closes.add(listener);
      return () => h.closes.delete(listener);
    },
    close: () => Net.close(id),
    unshift: (line) => {
      h.backlog.unshift(line);
    },
  };
}

export async function connect(host: string, port: number) {
  wire();
  const id = await Net.connect(host, port, 4000);
  return lineConnection(id);
}

export { Net };

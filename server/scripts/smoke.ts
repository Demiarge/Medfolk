// Checks a running relay end to end: node scripts/smoke.ts <address> [--big]
//   --big  also sends one packet of exactly the size limit and one byte over it.
// Expiry is checked when the server's EXPIRY_DAYS is tiny (start it with e.g. 0.0001 = 8.6 s).
import { randomBytes } from 'node:crypto';

import { MAILBOX_HEADER } from '../src/mailbox.ts';

const DAY_MS = 86_400_000;
const args = process.argv.slice(2);
const base = args.find((arg) => !arg.startsWith('--'))?.replace(/\/+$/, '');
const big = args.includes('--big');
if (!base) {
  console.error('usage: node scripts/smoke.ts <address> [--big]');
  process.exit(2);
}

const box = randomBytes(32).toString('base64url');
let failures = 0;

function check(name: string, ok: boolean, detail = ''): void {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail && !ok ? `  (${detail})` : ''}`);
}

function call(path: string, init: RequestInit = {}, withBox = true): Promise<Response> {
  const headers = new Headers(init.headers);
  if (withBox) headers.set(MAILBOX_HEADER, box);
  return fetch(`${base}${path}`, { ...init, headers });
}

async function upload(data: Uint8Array): Promise<{ status: number; seq?: number }> {
  const res = await call('/v1/packets', { method: 'POST', body: data });
  const body = (await res.json().catch(() => ({}))) as { seq?: number };
  return { status: res.status, seq: body.seq };
}

interface List {
  delivered: number;
  packets: { seq: number; at: number; size: number }[];
}

async function list(): Promise<List> {
  return (await (await call('/v1/packets')).json()) as List;
}

function same(a: Uint8Array, b: Uint8Array): boolean {
  return a.byteLength === b.byteLength && a.every((value, i) => value === b[i]);
}

const infoRes = await call('/v1/info', {}, false);
const info = (await infoRes.json()) as {
  service: string;
  expiryDays: number;
  maxPacketBytes: number;
};
check('info', infoRes.ok && info.service === 'medfolk-relay', JSON.stringify(info));
console.log(`      expiryDays=${info.expiryDays} maxPacketBytes=${info.maxPacketBytes}`);

check('no mailbox header -> 400', (await call('/v1/packets', {}, false)).status === 400);

const packets = [
  new TextEncoder().encode('hello from the smoke test'),
  new Uint8Array(randomBytes(64 * 1024)),
  new Uint8Array(randomBytes(1_000_000)),
];
const seqs: number[] = [];
for (const data of packets) {
  const { status, seq } = await upload(data);
  check(`upload ${data.byteLength} bytes -> 201`, status === 201 && typeof seq === 'number');
  if (seq !== undefined) seqs.push(seq);
}
const [s1 = 0, s2 = 0, s3 = 0] = seqs;
check('seqs increase', s1 < s2 && s2 < s3, seqs.join(','));

const before = await list();
check(
  'list shows all three, oldest first, with sizes',
  before.delivered === 0 &&
    before.packets.map((p) => `${p.seq}:${p.size}`).join() ===
      seqs.map((seq, i) => `${seq}:${packets[i]?.byteLength}`).join(),
  JSON.stringify(before),
);

for (const [i, seq] of seqs.entries()) {
  const res = await call(`/v1/packets/${seq}`);
  const data = new Uint8Array(await res.arrayBuffer());
  check(`download ${seq} matches`, res.ok && same(data, packets[i] ?? new Uint8Array()));
}

const del = await call(`/v1/packets?upTo=${s2}`, { method: 'DELETE' });
const delivered = ((await del.json()) as { delivered: number }).delivered;
check('delete up to the 2nd -> delivered = 2nd', del.ok && delivered === s2);
const after = await list();
check(
  'only the 3rd is left',
  after.delivered === s2 && after.packets.map((p) => p.seq).join() === String(s3),
  JSON.stringify(after),
);
check('deleted packet is gone -> 404', (await call(`/v1/packets/${s1}`)).status === 404);

const expiryMs = info.expiryDays * DAY_MS;
if (expiryMs <= 120_000) {
  console.log(`      waiting ${Math.ceil(expiryMs / 1000) + 2} s for expiry...`);
  await new Promise((done) => setTimeout(done, expiryMs + 2000));
  check('expired packet is gone -> 404', (await call(`/v1/packets/${s3}`)).status === 404);
  const expired = await list();
  check(
    'after expiry: nothing listed, delivered unchanged (so the sender resends the 3rd)',
    expired.delivered === s2 && expired.packets.length === 0,
    JSON.stringify(expired),
  );
} else {
  console.log('SKIP  expiry (start the server with a tiny EXPIRY_DAYS, e.g. 0.0001, to test it)');
  await call(`/v1/packets?upTo=${s3}`, { method: 'DELETE' });
}

const parallel = Array.from({ length: 10 }, (_, i) => Uint8Array.of(7, i));
const sent = await Promise.all(parallel.map((data) => upload(data)));
const parallelSeqs = sent.map((result) => result.seq ?? 0);
const afterParallel = await list();
check(
  '10 uploads at the same moment: 10 different seqs, all listed',
  sent.every((result) => result.status === 201) &&
    new Set(parallelSeqs).size === 10 &&
    afterParallel.packets.map((p) => p.seq).join() ===
      [...parallelSeqs].sort((a, b) => a - b).join(),
  JSON.stringify(afterParallel.packets.map((p) => p.seq)),
);
await call(`/v1/packets?upTo=${Math.max(...parallelSeqs)}`, { method: 'DELETE' });

if (big) {
  const max = info.maxPacketBytes;
  const exact = await upload(new Uint8Array(randomBytes(max)));
  check(`upload exactly ${max} bytes -> 201`, exact.status === 201, String(exact.status));
  if (exact.seq !== undefined) {
    const res = await call(`/v1/packets/${exact.seq}`);
    check('download the big packet', res.ok && (await res.arrayBuffer()).byteLength === max);
    await call(`/v1/packets?upTo=${exact.seq}`, { method: 'DELETE' });
  }
  const over = await upload(new Uint8Array(max + 1));
  check(`upload ${max + 1} bytes -> 413`, over.status === 413, String(over.status));
}

console.log(failures === 0 ? '\nAll checks passed.' : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);

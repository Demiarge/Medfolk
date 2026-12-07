import { formatHlc, HLC_ZERO, isHlc, parseHlc, tick, type Hlc } from './hlc';

// Per-phone write clock: the HLC for updated_at plus the local_seq counter.
export type ClockState = { hlc: Hlc; seq: number };

export const CLOCK_HLC_KEY = 'sync.hlc';
export const CLOCK_SEQ_KEY = 'sync.seq';

export const INITIAL_CLOCK: ClockState = { hlc: HLC_ZERO, seq: 0 };

export type Stamp = { updatedAt: string; localSeq: number };

export function advance(state: ClockState, now: number): { state: ClockState; stamp: Stamp } {
  const hlc = tick(state.hlc, now);
  const seq = state.seq + 1;
  return { state: { hlc, seq }, stamp: { updatedAt: formatHlc(hlc), localSeq: seq } };
}

/** Reads the persisted clock; bad or missing values start from zero. */
export function parseClock(hlcValue: string | undefined, seqValue: string | undefined): ClockState {
  let hlc = HLC_ZERO;
  let seq = 0;
  try {
    const parsed: unknown = hlcValue ? JSON.parse(hlcValue) : undefined;
    if (typeof parsed === 'string' && isHlc(parsed)) hlc = parseHlc(parsed);
  } catch {
    // keep zero
  }
  try {
    const parsed: unknown = seqValue ? JSON.parse(seqValue) : undefined;
    if (typeof parsed === 'number' && Number.isSafeInteger(parsed) && parsed >= 0) seq = parsed;
  } catch {
    // keep zero
  }
  return { hlc, seq };
}

export function serializeClock(state: ClockState): { hlc: string; seq: string } {
  return { hlc: JSON.stringify(formatHlc(state.hlc)), seq: JSON.stringify(state.seq) };
}

import type { BoxState, PacketInfo, Store } from '../src/mailbox.ts';

type Packets = Map<number, { info: PacketInfo; data: Uint8Array }>;

/** Store kept in plain maps. A transaction that throws puts everything back. */
export class MemoryStore implements Store {
  private states = new Map<string, BoxState>();
  private packetsByBox = new Map<string, Packets>();

  transaction<T>(fn: () => T): T {
    const states = new Map(this.states);
    const packetsByBox = new Map([...this.packetsByBox].map(([box, p]) => [box, new Map(p)]));
    try {
      return fn();
    } catch (error) {
      this.states = states;
      this.packetsByBox = packetsByBox;
      throw error;
    }
  }

  private packetMap(box: string): Packets {
    let packets = this.packetsByBox.get(box);
    if (!packets) {
      packets = new Map();
      this.packetsByBox.set(box, packets);
    }
    return packets;
  }

  box(box: string): BoxState | undefined {
    const state = this.states.get(box);
    return state ? { ...state } : undefined;
  }

  saveBox(box: string, state: BoxState): void {
    this.states.set(box, { ...state });
  }

  dropBox(box: string): void {
    this.states.delete(box);
    this.packetsByBox.delete(box);
  }

  boxes(): string[] {
    return [...this.states.keys()];
  }

  addPacket(box: string, info: PacketInfo, data: Uint8Array): void {
    this.packetMap(box).set(info.seq, { info: { ...info }, data: data.slice() });
  }

  packets(box: string): PacketInfo[] {
    return [...(this.packetsByBox.get(box)?.values() ?? [])]
      .map((packet) => ({ ...packet.info }))
      .sort((a, b) => a.seq - b.seq);
  }

  packet(box: string, seq: number): Uint8Array | undefined {
    return this.packetsByBox.get(box)?.get(seq)?.data.slice();
  }

  deletePacketsUpTo(box: string, seq: number): void {
    const packets = this.packetsByBox.get(box);
    for (const key of [...(packets?.keys() ?? [])]) if (key <= seq) packets?.delete(key);
  }

  deletePacketsAt(box: string, atOrBefore: number): void {
    const packets = this.packetsByBox.get(box);
    for (const [key, packet] of [...(packets ?? [])]) {
      if (packet.info.at <= atOrBefore) packets?.delete(key);
    }
  }
}

// Medfolk relay on Cloudflare Workers Free: the Worker answers /v1/info and hands every
// /v1/packets request to the Durable Object named after its mailbox id. Each object keeps one
// mailbox in its own SQLite database and sweeps it with an alarm.
import { DurableObject } from 'cloudflare:workers';

import {
  handle,
  isMailboxId,
  MAILBOX_HEADER,
  needsMailbox,
  Relay,
  relayConfig,
} from './mailbox.ts';
import { SCHEMA, SqlStore, type Sql, type SqlRow, type SqlValue } from './sql-store.ts';

function toBinding(value: SqlValue): SqlStorageValue {
  if (value instanceof Uint8Array) {
    return value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength) as ArrayBuffer;
  }
  return value;
}

function fromStorage(row: Record<string, SqlStorageValue>): SqlRow {
  const out: SqlRow = {};
  for (const [key, value] of Object.entries(row)) {
    out[key] = value instanceof ArrayBuffer ? new Uint8Array(value) : value;
  }
  return out;
}

function cloudflareSql(storage: DurableObjectStorage): Sql {
  return {
    run(query, ...params) {
      storage.sql.exec(query, ...params.map(toBinding));
    },
    all(query, ...params) {
      return storage.sql
        .exec(query, ...params.map(toBinding))
        .toArray()
        .map(fromStorage);
    },
    // BEGIN isn't allowed in Durable Object SQL; transactionSync is the way.
    transaction(fn) {
      return storage.transactionSync(fn);
    },
  };
}

export class Mailbox extends DurableObject<Env> {
  private readonly relay: Relay;
  private schemaReady = false;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.relay = new Relay(new SqlStore(cloudflareSql(ctx.storage)), relayConfig(env.EXPIRY_DAYS));
  }

  private ensureSchema(): void {
    if (this.schemaReady) return;
    this.ctx.storage.sql.exec(SCHEMA);
    this.schemaReady = true;
  }

  override async fetch(request: Request): Promise<Response> {
    this.ensureSchema();
    const response = await handle(request, this.relay, this.relay.config);
    await this.scheduleSweep();
    return response;
  }

  override async alarm(): Promise<void> {
    this.ensureSchema();
    this.relay.sweep();
    if (this.relay.store.boxes().length === 0) {
      // Nothing left: drop the whole database (and, with this compatibility date, the alarm).
      await this.ctx.storage.deleteAll();
      this.schemaReady = false;
      return;
    }
    await this.scheduleSweep(true);
  }

  private async scheduleSweep(replace = false): Promise<void> {
    const due = this.relay.nextSweep();
    if (due === undefined) return;
    const current = await this.ctx.storage.getAlarm();
    // setAlarm counts as a row written, so only move it when it would fire too late.
    if (replace || current === null || current > due) await this.ctx.storage.setAlarm(due);
  }
}

export default {
  async fetch(request, env): Promise<Response> {
    if (!needsMailbox(request)) return handle(request, undefined, relayConfig(env.EXPIRY_DAYS));
    const box = request.headers.get(MAILBOX_HEADER);
    if (!isMailboxId(box)) {
      return Response.json(
        { error: 'bad_mailbox' },
        { status: 400, headers: { 'cache-control': 'no-store' } },
      );
    }
    return env.MAILBOX.getByName(box).fetch(request);
  },
} satisfies ExportedHandler<Env>;

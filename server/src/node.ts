// Medfolk relay on plain Node (22.18 or newer), no dependencies: `node src/node.ts`.
// Settings come from the environment: PORT (8080), HOST (127.0.0.1, put Caddy or another https
// proxy in front), DB_PATH (medfolk-relay.db), EXPIRY_DAYS (10).
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import { DatabaseSync, type StatementSync } from 'node:sqlite';
import { Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';

import { handle, Relay, relayConfig, type RelayConfig } from './mailbox.ts';
import { SCHEMA, SqlStore, type Sql, type SqlRow } from './sql-store.ts';

const HOUR_MS = 3_600_000;

export function nodeSql(db: DatabaseSync): Sql {
  const statements = new Map<string, StatementSync>();
  const prepare = (query: string): StatementSync => {
    let statement = statements.get(query);
    if (!statement) {
      statement = db.prepare(query);
      statements.set(query, statement);
    }
    return statement;
  };
  let depth = 0;
  return {
    run(query, ...params) {
      prepare(query).run(...params);
    },
    all(query, ...params) {
      return prepare(query).all(...params) as SqlRow[];
    },
    transaction(fn) {
      if (depth > 0) return fn();
      db.exec('BEGIN IMMEDIATE');
      depth++;
      try {
        const result = fn();
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      } finally {
        depth--;
      }
    },
  };
}

export function openDatabase(path: string): DatabaseSync {
  const db = new DatabaseSync(path);
  if (path !== ':memory:') db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');
  db.exec(SCHEMA);
  return db;
}

function toRequest(req: IncomingMessage): Request {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    for (const one of Array.isArray(value) ? value : [value]) headers.append(name, one);
  }
  const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
  const init: RequestInit & { duplex?: 'half' } = { method: req.method, headers };
  if (hasBody) {
    init.body = Readable.toWeb(req) as unknown as ReadableStream<Uint8Array>;
    init.duplex = 'half';
  }
  return new Request(`http://localhost${req.url ?? '/'}`, init);
}

async function send(res: ServerResponse, response: Response): Promise<void> {
  const body = new Uint8Array(await response.arrayBuffer());
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(body);
}

export interface RunningServer {
  url: string;
  relay: Relay;
  close(): Promise<void>;
}

export async function startServer(options: {
  port: number;
  host: string;
  dbPath: string;
  config: RelayConfig;
}): Promise<RunningServer> {
  const db = openDatabase(options.dbPath);
  const relay = new Relay(new SqlStore(nodeSql(db)), options.config);
  const server = createServer((req, res) => {
    handle(toRequest(req), relay, options.config)
      .then((response) => send(res, response))
      .catch((error: unknown) => {
        console.error('medfolk-relay:', error instanceof Error ? error.message : error);
        if (!res.headersSent) res.writeHead(500);
        res.end();
      });
  });

  relay.sweep();
  const expiryMs = options.config.expiryDays * 86_400_000;
  const sweeper = setInterval(() => relay.sweep(), Math.max(1000, Math.min(HOUR_MS, expiryMs)));
  sweeper.unref();

  await new Promise<void>((done) => server.listen(options.port, options.host, done));
  const address = server.address() as AddressInfo;
  const host = address.family === 'IPv6' ? `[${address.address}]` : address.address;
  return {
    url: `http://${host}:${address.port}`,
    relay,
    async close() {
      clearInterval(sweeper);
      await new Promise<void>((done) => server.close(() => done()));
      db.close();
    },
  };
}

const isMain = process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;

if (isMain) {
  const config = relayConfig(process.env.EXPIRY_DAYS);
  const running = await startServer({
    port: Number(process.env.PORT ?? 8080),
    host: process.env.HOST ?? '127.0.0.1',
    dbPath: process.env.DB_PATH ?? 'medfolk-relay.db',
    config,
  });
  console.log(`Medfolk relay on ${running.url}, packets expire after ${config.expiryDays} days`);
  const stop = (): void => {
    running.close().then(
      () => process.exit(0),
      () => process.exit(1),
    );
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

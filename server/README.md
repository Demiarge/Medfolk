# Medfolk relay server

An optional, tiny server that lets Medfolk phones sync over the internet. Without it, phones sync
only on the same Wi-Fi.

It is a mailbox, nothing more. A phone leaves an encrypted package for a paired phone. The other
phone picks it up later, merges it and tells the server to delete it. The two phones never need to
be online at the same time.

There is no public server. You host your own, either free on Cloudflare or on any machine with
Node.js, and type its address into the app (Settings → Sync → Server address) on every phone.

## What the server can and can't see

Everything is encrypted on the phone with a key that only the two paired phones have. The server
never decrypts or reads anything.

- **It sees:** encrypted data, sizes, upload and download times, and the IP addresses of the
  phones.
- **It never sees:** names, medicines, doses, prices, photos or anything else from the app.

Each mailbox has a long random id that the phones work out from their shared pairing secret.
Knowing the id is the only permission; there are no accounts. Ids travel in a request header, not
in the URL, so they don't end up in access logs.

## How long data stays

- A package is deleted as soon as the receiving phone has processed it.
- A package nobody picked up is deleted after `EXPIRY_DAYS` (default **10**). The sending phone
  notices and sends it again later, so nothing is lost.
- An empty mailbox keeps two numbers (the last package number and how far the receiver got) for
  3 × `EXPIRY_DAYS` after its last use, then it is removed too.
- One upload is at most 7.9 MB. The app splits bigger things (photos, PDFs) into several
  packages, so there is no limit on how much can be synced.
- If the server's storage is full, it answers "full" (HTTP 507) and the phone tries again later.

## Option 1: Cloudflare (free)

Runs on the Workers **Free** plan: one Worker and a SQLite-backed Durable Object per mailbox.
You need a free Cloudflare account and Node.js 22.18 or newer on your computer.

```bash
cd server
npm ci
npx wrangler login      # opens the browser once
npx wrangler deploy
```

The deploy prints the address, for example `https://medfolk-relay.<your-subdomain>.workers.dev`.
Open `<address>/v1/info` in a browser: it should show `"service":"medfolk-relay"`. Enter the
address in the app.

The `<your-subdomain>` part is your account's workers.dev name. You can change it in the dashboard
(Workers & Pages → **Change** next to "Your subdomain").

**Your own domain (optional).** The domain has to be on Cloudflare already. In the dashboard:
Workers & Pages → `medfolk-relay` → Settings → Domains & Routes → Add → Custom Domain. Cloudflare
creates the DNS record and the certificate. If you then want to switch off the workers.dev address,
set `"workers_dev": false` in `wrangler.jsonc` and deploy again (switching it off only in the
dashboard is undone by the next deploy).

### Staying free

- The Free plan has daily limits: 100,000 requests, 100,000 rows written and 5 million rows read,
  and 5 GB of storage in total. A family uses a tiny part of that.
- When a daily limit is reached, requests fail (Cloudflare error 1027) until the limits reset at
  00:00 UTC. That doesn't move you to a paid plan; the phones simply try again later.
- Don't upgrade the account to Workers Paid, and don't add other products (KV, R2, D1, Queues,
  Logpush) for this Worker: the relay doesn't need them.
- `wrangler.jsonc` turns request logs (observability) off, so Cloudflare doesn't keep a log of
  IP addresses and times for this Worker. Leave it off.

## Option 2: Your own server with Node.js

`src/node.ts` runs with plain `node`, with no packages to install. It needs **Node.js 22.18 or
newer** (it was tested on 24; 24 LTS or newer is recommended). Data is kept in one SQLite file.

Android doesn't allow plain `http://` addresses in release builds, so put an https proxy in front.
[Caddy](https://caddyserver.com/docs/install) does that with a two-line config and gets the
certificate by itself.

1. Point a domain name (for example `relay.example.com`) at the server and open ports 80 and 443.
2. Copy the `server` folder to the server, for example to `/opt/medfolk-relay` (only `src/` and
   `package.json` are needed).
3. Run it as a service. `/etc/systemd/system/medfolk-relay.service`:

   ```ini
   [Unit]
   Description=Medfolk relay
   After=network.target

   [Service]
   # `which node` shows the right path
   ExecStart=/usr/bin/node /opt/medfolk-relay/src/node.ts
   WorkingDirectory=/opt/medfolk-relay
   Environment=DB_PATH=/var/lib/medfolk-relay/relay.db
   Environment=EXPIRY_DAYS=10
   DynamicUser=yes
   StateDirectory=medfolk-relay
   Restart=on-failure

   [Install]
   WantedBy=multi-user.target
   ```

   ```bash
   sudo systemctl daemon-reload
   sudo systemctl enable --now medfolk-relay
   ```

4. `/etc/caddy/Caddyfile`:

   ```
   relay.example.com {
       reverse_proxy 127.0.0.1:8080
   }
   ```

   ```bash
   sudo systemctl reload caddy
   ```

5. Open `https://relay.example.com/v1/info` in a browser, then enter `https://relay.example.com`
   in the app.

Settings (environment variables):

| Variable      | Default            | Meaning                                                      |
| ------------- | ------------------ | ------------------------------------------------------------ |
| `PORT`        | `8080`             | Port to listen on                                            |
| `HOST`        | `127.0.0.1`        | Address to listen on (keep it local behind the https proxy)  |
| `DB_PATH`     | `medfolk-relay.db` | The SQLite file                                              |
| `EXPIRY_DAYS` | `10`               | Days before undelivered packages are deleted                 |

## Changing EXPIRY_DAYS

- **Cloudflare:** change `"EXPIRY_DAYS"` under `vars` in `wrangler.jsonc` and run
  `npx wrangler deploy`. A value set only in the dashboard is replaced by the file on the next
  deploy.
- **Node:** change `Environment=EXPIRY_DAYS=...` and `sudo systemctl restart medfolk-relay`.

Decimals work (`0.5` = 12 hours). A shorter time saves space on the server; phones that are
offline longer than this just send their packages again.

## Checking a server

From the `server` folder (Node.js 22.18 or newer, no install needed):

```bash
node scripts/smoke.ts https://relay.example.com
node scripts/smoke.ts https://relay.example.com --big   # also a 7.9 MB upload and one too big
```

It uploads, lists, downloads and deletes a few test packages in a fresh mailbox. The expiry check
runs only when the server's `EXPIRY_DAYS` is tiny (start a test server with `EXPIRY_DAYS=0.0001`,
about 9 seconds).

## Who can use it

Anyone who knows the address can upload packages into new mailboxes, but nobody can read or
delete a mailbox without its id. Share the address only with your family. On the Cloudflare Free
plan, misuse can't cost money: it can only use up the daily limits.

## API

All requests to `/v1/packets` carry the header `Medfolk-Mailbox: <id>` (32 to 128 characters of
`A-Z a-z 0-9 _ -`).

| Request                       | Answer                                                        |
| ----------------------------- | ------------------------------------------------------------- |
| `GET /v1/info`                | `{ service, api, expiryDays, maxPacketBytes }`                |
| `POST /v1/packets` (bytes)    | `201 { seq }`; `413` too big; `507` storage full              |
| `GET /v1/packets`             | `{ delivered, packets: [{ seq, at, size }] }`, oldest first   |
| `GET /v1/packets/<seq>`       | the bytes, or `404` once deleted or expired                   |
| `DELETE /v1/packets?upTo=<n>` | deletes everything up to `n`; `{ delivered }`                 |

`seq` numbers only go up, also across a mailbox being removed and made again. `delivered` is the
highest number the receiver deleted. A package the sender uploaded that is above `delivered` and
no longer listed has expired and needs to be sent again.

## Development

```bash
cd server
npm ci
npm run check                       # typecheck (Worker and Node) + tests
npm run dev                         # the Cloudflare version locally (wrangler dev, port 8787)
EXPIRY_DAYS=0.0001 npm start        # the Node version locally (port 8080)
node scripts/smoke.ts http://127.0.0.1:8787
```

Layout: `src/mailbox.ts` holds the rules and the HTTP API, written once against a small storage
interface. `src/sql-store.ts` is that storage in SQLite, used by both `src/cloudflare.ts`
(Durable Object) and `src/node.ts` (`node:sqlite`). Tests in `test/` run with `node --test`.

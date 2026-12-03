# Deployment preparation and operator runbook

**Prepared, not deployed.** Owner approval is required for the hosting provider/cost and public repository release. No resources, paid plan, domain, public HTTPS URL or Devpost submission have been created.

## Architecture and recommended provider configuration

Use one long-running Node.js 22 process, one persistent writable filesystem and SQLite. A single origin serves React assets, REST and Socket.IO. Do not use static hosting alone, serverless functions, ephemeral SQLite, horizontal scaling or multiple Node workers against this prototype's presence/rate state.

Proposed public judge deployment: **Render native Node web service with a persistent disk**, subject to owner approval of its paid service/storage requirements. Keep the existing Fedora LAN deployment for the actual internet-independent demonstration. Render is a proposal, not an account selection or purchase. The optional Dockerfile supports an equivalent single-host container installation.

| Setting | Prepared value |
| --- | --- |
| Runtime | Node 22; root npm workspace. |
| Build | `npm ci && npm run build` |
| Start | `npm start` |
| Instances | Exactly one. |
| Health-check path | `/api/health` (HTTP 200; includes SQLite `SELECT 1` readiness). |
| Disk | Persistent mount `/var/data`, initially modest capacity with WAL/backup headroom. |
| Database | `/var/data/deadnet/deadnet.sqlite`, created only at runtime. |
| Mode | `hosted`; explicit public HTTPS origin, invite-only judge registration. |
| Small demo caps | Override `MAX_DEVICES=20`, `MAX_CHANNELS=32`; keeps the demo within the intended small-network scope. |
| TLS | Provider TLS/WSS termination; verify actual forwarded-header/proxy behavior before sign-off. |

Render documents that its filesystem is otherwise ephemeral, disks require a paid service and are available only at runtime; disk-backed services have one instance and brief deploy downtime. Check current terms/costs before approval. [Persistent disks](https://render.com/docs/disks), [web service binding](https://render.com/docs/web-services), [health checks](https://render.com/docs/health-checks).

## Environment

Copy [.env.example](../.env.example) for local use, or configure secret environment values in the hosting dashboard. Do not paste real invitation codes/tokens into documentation, source control, demo video or public submission text.

| Variable | Default / requirement |
| --- | --- |
| `NODE_ENV` | Set `production` for deployment; production entry point requires built frontend. |
| `HOST` | `127.0.0.1`; use `0.0.0.0` for LAN/provider container binding. |
| `PORT` | `4000`; integer 1–65535. A provider-assigned `PORT` takes precedence over examples. |
| `DB_PATH` | `./data/deadnet.sqlite`; hosted: set an absolute path **inside the mounted volume**. Hosted rejects `:memory:`. |
| `DEPLOYMENT_MODE` | `lan` or `hosted`; other values fail startup. |
| `PUBLIC_ORIGIN` | Hosted required: exact `https://HOST[:PORT]`, no path/trailing slash/credentials. |
| `ALLOWED_ORIGINS` | Optional comma-separated exact HTTP(S) browser origins; hosted entries require HTTPS. No `*`. Default LAN same-origin; hosted public origin. |
| `TRUST_PROXY` | `false`; enable only behind a controlled proxy that overwrites forwarding headers. |
| `TRUSTED_PROXIES` | With trust enabled, default `loopback`. Explicit IPs/CIDRs or proxy-addr named groups; never set all addresses. Applies to both HTTP and socket client-IP/TLS interpretation. |
| `REGISTRATION_MODE` | LAN `open`, hosted `invite`; `closed` disables new registration. Hosted rejects `open`. Existing device tokens still reconnect. |
| `REGISTRATION_CODE` | Invite required, at least 16 characters. Generate at least 24 random bytes; distribute privately to judges. Not returned by health or stored in browser IndexedDB. |
| `MAX_DEVICES` | `200`; rejected registrations do not evict users. |
| `MAX_CHANNELS` | `100`; includes the default general channel. |
| `MAX_MESSAGES` | `20000`; includes normal/DM/SOS messages. New sends fail visibly at capacity. |
| `MAX_DB_BYTES` | `268435456` (256 MiB logical SQLite pages). Volume needs additional WAL/backup/headroom; this is not a physical disk quota. |
| `MAX_CONNECTIONS` | `100` Engine.IO clients; additionally five active sockets/device. |
| `STATIC_DIR` | Defaults to built frontend next to backend package; optional absolute override. |

All capacity values are positive safe integers. Invalid configuration fails startup. New database directories use mode 0700 and the production process uses umask 0077. Existing directories/data are preserved, not recursively chmodded or replaced. The service account must own/write the mount. No build command should create the production database.

Generate an invitation locally and save it directly into the provider's secret settings:

```bash
node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"
```

Keep it out of terminal recordings. Do not commit the output.

## Native hosting: steps after approval

1. Owner approves provider, ongoing cost, GitHub visibility and demonstration-data policy. Create the repository/service only then; keep auto-deploys controlled during verification.
2. Set build/start/health settings above, choose Node 22 and attach the persistent disk. Configure `HOST=0.0.0.0`, `NODE_ENV=production`, `DEPLOYMENT_MODE=hosted`, `DB_PATH=/var/data/deadnet/deadnet.sqlite`, `PUBLIC_ORIGIN=https://ACTUAL_SERVICE_HOST`, `REGISTRATION_MODE=invite` and the secret code.
3. Configure the **actual controlled proxy peer IPs/CIDRs** in `TRUSTED_PROXIES` and `TRUST_PROXY=true`. Render's proxy is not assumed to be loopback. Confirm its current network/header contract; do not blindly use a hop count or trust client-supplied first `X-Forwarded-For`. If the platform exposes only private proxy peers, `uniquelocal` is acceptable only after verifying direct backend ingress is restricted to the platform proxy. Narrow it further where possible. Do not disable the HTTPS check to fix a 426.
4. Deploy, then verify real public HTTPS and WSS in two distinct browser profiles. Check invitation rejection/acceptance, visible hosted notice, general/DM delivery, reload, allowed/denied origins, persistence through a redeploy and graceful restart. A local TLS test does not complete this step.
5. Confirm public HTTP is redirected/rejected at the edge; malicious `Origin` and spoofed forwarding headers do not bypass admission. Leave `/api/health` usable for internal HTTP probes; all other hosted application traffic requires trusted TLS.
6. Give judges the **actual** public URL and access code via private organizer-supported instructions. Keep the code out of public README/Devpost copy. Provide local setup if private invitations cannot be distributed. Do not publish a made-up URL.

These steps remain pending. No claim is made that Render's proxy/disk behavior has been tested for this project.

## Local production and LAN commands

```bash
npm ci
npm run build
NODE_ENV=production HOST=127.0.0.1 PORT=4000 DB_PATH=./data/local-demo.sqlite npm start
```

For a trusted LAN, change only `HOST=0.0.0.0` and use the machine's Wi-Fi IPv4 address on other devices. Fedora firewall instructions and the narrower owner-confirmed test are in [Phase 6](phase6-completion.md). The host application remains available while the internet/WAN is disconnected; stopping the server is a separate outage.

## Docker option

The multi-stage [Dockerfile](../Dockerfile) builds native SQLite on Debian/Node 22, prunes dev dependencies and runs as UID 1000 (`node`). The [ignore file](../.dockerignore) excludes local databases, secrets, test archives and Git metadata from the image. Source evidence stays in Git.

```bash
docker build -t deadnet:local .
docker volume create deadnet-data
docker run --name deadnet-demo --init --rm -p 127.0.0.1:4000:4000 --mount source=deadnet-data,target=/app/data deadnet:local
```

For a repeatable disposable smoke test after building, run `DEADNET_CONTAINER_ENGINE=docker DEADNET_CONTAINER_IMAGE=deadnet:local node scripts/verify-phase7-container.mjs`. It creates and removes only its own test container/volume. With Podman, build using `--format docker` to preserve HEALTHCHECK metadata.

A named volume persists after `--rm`; do not remove it unintentionally. For a Fedora bind mount, provision a dedicated directory writable by container UID 1000 and use the appropriate SELinux `:Z` labeling; do not grant world-write access or relabel unrelated directories. Docker's new named volume initializes ownership from the image directory; a provider-mounted/bind volume may need explicit provisioning. Podman has user-namespace ownership differences; follow its local volume guidance. A container smoke test status is recorded in the preparation report; do not assume image execution was verified from a Dockerfile alone.

For an existing VM, bind the application port to loopback and terminate HTTPS with a maintained Caddy/nginx proxy on that host. Trust only loopback, and have the proxy overwrite `X-Forwarded-Proto` and append/replace forwarded IP headers correctly. Configure WebSocket upgrades and sensible connection/time limits. Do not expose the raw Node port to the internet. This can reuse the Docker image, but no VM/proxy has been provisioned.

## Health, stop, backup and capacity

`GET /api/health` is public, uncached and intentionally excluded from HTTP API rate limits. It reports `status: ok`, `database: ready`, app/mode/registration policy and uptime, without storage paths or secrets. Production startup checks configuration/assets, and verifies SQLite can open/schema-initialize before listening. Port binding failures exit nonzero with a generic operational message. SIGTERM/SIGINT close sockets, HTTP and SQLite; a 10-second upper shutdown deadline prevents indefinite hangs.

Back up using better-sqlite3's backup API under the service account, to a private path with sufficient space, or stop the service and copy the complete cold database. Test restoration into a separate path before relying on backups. Main file alone while a WAL is active is not a valid backup procedure. Do not restore arbitrary provider disk snapshots over a running database. Monitor free disk space and database/WAL size.

Caps do not automatically delete history, reset users or reserve SOS capacity. Rejections are visible; at capacity, contact the operator. For a public demo, close registration first, archive/back up privately and obtain owner authorization for any data reset. Use a different database/volume for public fictional data than for the owner's LAN communications. Never ship the local `data/` directory or copy live participant data into the image.

## Approval and release gates

- [ ] Owner approves hosting provider and any recurring cost.
- [ ] Owner approves repository name/visibility and public release, including commit metadata and approved screenshots.
- [ ] Real public HTTPS/WSS deployment passes checks, including persistence after redeploy and proxy trust.
- [ ] Private judge invitation delivery confirmed.
- [ ] Final video recorded, reviewed and publicly accessible as required by organizer rules.
- [ ] Actual Devpost submission completed and verified separately.

Deployment and publishing are explicitly outside this preparation commit. Phase 8 is not started.

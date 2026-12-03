# ☢ DEADNET

**When the world goes offline, humanity stays connected.**

An experimental emergency command centre for local-network communication, durable messages and SOS coordination, with an isolated network resilience simulator. Built for **Kiroween 2026 · Frankenstein**.

> **Prototype, not a certified emergency system.** It does not contact emergency services or guarantee delivery. Public demonstrations accept fictional data only; no confidential or real emergency information.

When internet access fails but a local router and server still work, people need a way to exchange short updates. DEADNET keeps communication on that reachable network. Messages composed in an already-open app survive temporary server interruptions in IndexedDB and retry after reconnection. The server remains essential: simulated multi-hop routing is a teaching/demo tool, not a physical mesh transport.

## See the command centre

![DEADNET emergency operations dashboard](docs/evidence/phase7/overview-1440.png)

| Live server-mediated connections | Isolated resilience simulation |
| --- | --- |
| ![Live network map](docs/evidence/phase7/live-network-map.png) | ![Survival Simulator](docs/evidence/phase7/simulator-1440.png) |

These are automated production-browser screenshots with fictional test data. They are not physical-phone evidence.

## Core features

- Device registration with server-issued tokens; channels and private direct messages.
- SQLite persistence, ordered per-stream sequences, device receipts and deduplicated rendering.
- Durable IndexedDB history, outbox, pending acknowledgements and gap recovery.
- Four SOS levels, global critical alerts and explicit human acknowledgement separate from delivery.
- Real authenticated presence and a map of client-to-server sessions, including multi-tab presence.
- Six-node BFS simulator with normal routing, relay failure, partition, restoration and reset; no real messages are sent by it.
- Responsive dark interface, keyboard controls, reduced-motion support and honest connectivity indicators.
- Hosted-demo invitations, origin restrictions, bounded resources and an HTTPS proxy boundary.

**Live demo:** https://deadnet-6tzb.onrender.com · **Public source:** https://github.com/dlyte001/deadnet

**Status:** local MVP and public HTTPS/Socket.IO communication verified. Hosted registration requires a private invitation and uses temporary storage. Physical LAN messaging is owner-confirmed; broader physical SOS/recovery tests, the final video and Devpost submission are not claimed. See the [final review and outstanding materials](docs/phase7-final-review.md).

## Three-command judge setup

Install Node.js **22** and npm **10** (native SQLite may require Python 3, make and a C++ compiler if no prebuilt binary is available). From a checkout:

```bash
npm ci
npm run build
npm start
```

Open **http://127.0.0.1:4000**. Open a second browser profile/incognito session for a second device; two ordinary tabs share one identity. Register fictional callsigns and send a message. Health: `GET /api/health`.

## Run on a LAN without internet

Install/build before disconnecting WAN. Keep the router's Wi-Fi/local network running:

```bash
HOST=0.0.0.0 PORT=4000 DB_PATH=./data/deadnet-lan.sqlite DEPLOYMENT_MODE=lan npm start
```

Find Fedora's Wi-Fi IPv4 address with `ip -4 address`. Open `http://YOUR_LAN_IPV4:4000` on phones on the same Wi-Fi. Permit TCP 4000 in the actual active firewall zone for this trusted test only; do not disable the firewall. Router client isolation must permit communication. Detailed commands and an unchecked broader checklist are in the [Phase 6 report](docs/phase6-completion.md#physical-wi-fi-lan-checklist--messaging-confirmed-broader-checks-pending).

**Owner-performed test, December 3, 2026:** a Fedora laptop and physical smartphone exchanged Coordinator/FieldMedic DMs at `10.40.85.106:4000`, with the phone reporting no internet/browser offline, DEADNET server connected, and `1/1 delivered`. This is the owner's reported screenshot evidence, distinct from automated Chrome tests. [Evidence scope](docs/evidence/phase7/owner-lan-verification.md). Physical SOS, restart and outbox synchronization have not been separately confirmed.

## Hosted demonstration

Use one Node 22 Express/Socket.IO process serving frontend, API and WebSockets. Build: `npm ci && npm run build`; start: `npm start`; health: `/api/health`.

Owner-approved hosting is **Render Free Web Service ($0)** with **temporary hosted SQLite**, using [render.yaml](render.yaml). No paid disk, database service or subscription. Local LAN Mode keeps durable SQLite in `./data/deadnet.sqlite`; its restart persistence is unchanged.

**Temporary hosted demonstration:** internet required. Identities, messages and server history may reset on restart, redeploy or sleep; cold starts can delay access. Use fictional data only. Rejected old identities stop retrying and offer explicit re-registration using the private invitation. Copy queued drafts from Backend settings before resetting local data. This public demo is not a reliable emergency service or an internet-independent deployment.

[Exact Render settings, environment variables, proxy verification and recovery checks](docs/deployment.md). Public repository name **deadnet**, visibility **Public**, branch **main** are approved. Public proxy checks passed at **https://deadnet-6tzb.onrender.com**, including authenticated HTTP/WSS messaging, invitations and Origin enforcement. [Proxy review and verification limits](docs/render-proxy-fix.md). **Checkpoint 32 remains pending** for the broader public recovery/submission checklist. Production proxy diagnostics are retired: the next deployment ignores even a stale `PROXY_DIAGNOSTICS=true` flag. Keep the dashboard value `false`.

## Architecture and stack

```mermaid
flowchart LR
  A[React browser A / IndexedDB] <-->|HTTP + Socket.IO| S[One Node.js server<br/>Express + Socket.IO]
  B[React browser B / IndexedDB] <-->|HTTP + Socket.IO| S
  S <--> D[(Persistent SQLite / WAL)]
  A --> G[Local BFS simulator
No real transport]
```

React 18 · TypeScript · Vite · Tailwind · Lucide · React Flow · Express · Socket.IO · better-sqlite3 · IndexedDB/idb · Zod · Vitest · fast-check. Pure shared algorithms live in `packages/shared`; browser and backend are separate workspaces. [Architecture, data and contracts](docs/architecture.md) reference the preserved detailed specifications.

## Survival Simulator demo

1. **A · Normal operation:** A → B → D → F, delivered in simulation.
2. **B · Relay failure:** relay B disabled; alternative A → C → E → F.
3. **C · Network partition:** B and C disabled; no route, undeliverable.
4. Restore a node and reset. The real message/SOS history must remain unchanged.

Graph lines in Network Map show server-mediated sessions; dashed simulator links are virtual. These do not model measured radio links or implement peer-to-peer forwarding.

## Tests and development

```bash
npm run typecheck
npm run build
npm test
npm run lint
npm audit
node scripts/verify-phase7-browser.mjs
node scripts/verify-phase7-hosted.mjs
node scripts/verify-render-free-browser.mjs
python3 scripts/check-release.py
```

The browser checks require installed Chrome and local listening permissions; they create disposable databases/profiles. Hosted verification uses a local self-signed TLS test proxy, not a public deployment. Test evidence/results: [Phase 6](docs/phase6-completion.md), [Phase 7 preparation](docs/phase7-preparation.md) and [Render Free adaptation](docs/render-free-completion.md).

For development, build shared code once with `npm run build`, then run `npm run dev` (or backend/frontend dev scripts) yourself. Vite proxies API and sockets to port 4000; a cross-origin request needs an explicit server `ALLOWED_ORIGINS` entry. The default production app is single origin.

## Kiro and continuation

Kiro produced the requirements, design, task plan, steering, hook configuration, initialization, shared logic/property tests, complete backend and partial frontend. Credits ran out during the frontend work. Codex completed and verified the continuation. [Genuine Kiro usage and commit references](docs/kiro-usage.md), [preserved `.kiro`](.kiro), and [handoff archive](docs/evidence/kiro-phase4-incoming.tar.gz) show this boundary without fabricated sessions or hook executions.

## Limitations and roadmap

No E2EE, verified real-world identities, emergency-service integration or guaranteed delivery. LAN HTTP is unencrypted. Browser “offline” does not prove the local server is unreachable. There is no service worker, so cold offline reload is unsupported; keep the application open during an outage. Public-demo storage is bounded and can reject further writes. It is a demonstration, not confidential communications infrastructure. [Security model and operational limits](docs/security.md).

Future work, **not implemented in this release**: advisory emergency classification, PWA/offline shell, optional local AI and experimental peer-to-peer transport. These are Phase 8 items and must not be inferred from simulator behavior.

Submission drafts and a video script under three minutes are in [docs/submission](docs/submission). No Devpost action has been performed.

## License

[MIT](LICENSE) · © 2026 DEADNET contributors.

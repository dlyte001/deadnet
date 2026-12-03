# Render Free adaptation — completion and deployment handoff

Date: December 3, 2026 (WAT). Starting commit: `93da2f6`. Owner-approved decisions: $0, Render Free Web Service, public GitHub repository `deadnet`, default branch `main`, no paid disk/subscription. This is a Codex continuation of the preserved Kiro/Codex project, not a restart. Phase 8 is untouched. **Checkpoint 32, Task 29.3 and parent 29 remain unchecked pending actual public deployment verification.**

## Implemented and retained

- One Node 22 Express/Socket.IO process and SQLite, existing npm workspaces and unchanged lockfile. No PostgreSQL, paid resource, external datastore or additional application dependency.
- Durable Local LAN Mode remains the default: persistent local file at `./data/deadnet.sqlite`; restart recovery is verified again. Existing Docker LAN named-volume configuration remains available.
- Explicit Temporary Hosted Demonstration Mode: `STORAGE_MODE=ephemeral`, SQLite file at `/tmp/deadnet-demo/deadnet.sqlite`. Health/stats report storage mode; registration and authenticated screens show that identities, messages and server history may reset on restart/sleep. This does not weaken SQLite transactions within a running instance.
- Hosted invalid tokens stop socket and authenticated API retries immediately. The terminal rejection is stored in IndexedDB, survives reload and offers explicit identity reset. Local records/queued drafts remain until that action. Settings exposes old queued text for copying; reset clears scoped history, outbox, cursors and acknowledgements before a fresh identity is registered. Old work is not silently sent into a reset server history. Reload other ordinary tabs after reset; tabs share identity storage.
- Invitation registration, token authorization, HTTP/WebSocket Origin validation, TLS enforcement, security headers, parser/transport limits, capacity/rate limits and generic errors remain enabled. Temporary outages retain normal recovery behavior. No unauthenticated bypass or automatic open registration was introduced.
- [render.yaml](../render.yaml) creates only a native Node Free web service, branch main, Frankfurt region, auto-deploy off, no disk/datastore. Build `npm ci && npm run build`; start `npm start`; health `/api/health`. Dev build tools are explicitly included for npm ci in production mode.
- [Deployment runbook](deployment.md) provides the full exact environment table, dashboard settings, private invitation handling, proxy assumptions, manual verification and LAN backup instructions. README, architecture/security notes, judge instructions, submission drafts/checklist and video guidance explain temporary hosting. The original Phase 7 proposal/report remains preserved and clearly labeled superseded.

## HTTPS and proxy review

Primary Render documentation confirms edge TLS termination, internal HTTP forwarding, WSS support, an ephemeral Free filesystem and absence of persistent disks on Free. [Ingress](https://render.com/tutorials/web-service-vs-static-site/web-services), [WebSockets](https://render.com/docs/websocket), [Free limitations](https://render.com/docs/free), [Blueprint reference](https://render.com/docs/blueprint-spec), [Node version selection](https://render.com/docs/node-version).

The Blueprint uses `TRUST_PROXY=true` with **bounded `TRUSTED_PROXIES=10.0.0.0/8`**, not arbitrary peer trust or a hop count. This private ingress range is a configuration assumption awaiting actual provider verification, not a claimed published permanent Render CIDR guarantee. The app continues to reject insecure hosted traffic except HTTP health probes. Forwarded TLS is accepted only from allowlisted immediate peers, exact `https` only; forwarded IP processing stops at the nearest untrusted address. Tests reject public/loopback spoofing under this allowlist, mixed schemes and forged leftmost IPs. Public proxies outside the allowlist can share a conservative rate bucket; verify actual judge access.

Actual Render peer addresses/header overwriting, raw ingress isolation, public HTTP redirects and WSS must be checked before sign-off. If actual peers differ, configure verified controlled ranges; do not globally trust forwarding headers or disable TLS enforcement. Local TLS verification uses an explicitly trusted loopback proxy, not the proposed Render peer range, and cannot certify Render's network.

## Verification results

Runtime: Node `v22.22.2`, npm `10.9.7`. Final command outputs and structured results are under [evidence/render-free](evidence/render-free).

| Check | Result |
| --- | --- |
| `npm ci` | PASS; existing lockfile, 489 packages installed, 493 audited |
| `npm run build` | PASS; shared/backend/frontend production builds |
| `npm run typecheck` | PASS, all workspaces |
| `npm run lint` | PASS |
| `npm test` | **239 passed in 28 files**: all original 234 retained plus four backend and one frontend case |
| `npm audit` | PASS, **zero vulnerabilities** |
| `git diff --check` | PASS |
| New hosted browser runner | PASS; production Express + real local HTTPS/WSS + two isolated Chrome profiles, actual closed/deleted disposable SQLite DB and restart |
| Existing LAN browser runner | PASS, **17 acceptance groups, 28 page/viewport checks**, no runtime exceptions or external application requests |
| Blueprint YAML | Locally parsed; Free/one service/no disk/no datastore, string env values, exact commands/health/auto-deploy settings checked. Not applied or provider-API validated |
| Public repository | Anonymous GitHub API HTTP 200: `dlyte001/deadnet`, `private: false`, `default_branch: main`; remote HEAD before this adaptation was `93da2f6` |
| Release scan | PASS; working files, reachable Git text/history and all 24 Kiro archive members; no flagged secrets/sensitive tracked filenames |

The four backend additions cover storage defaults/invalid configurations, proxy trust boundaries, stale credentials after a real file reset with invitation enforcement and fresh sends, and durable LAN identity/message persistence after restart. The frontend addition verifies terminal hosted rejection, stored history/outbox retention, rejected state through reload without a new socket, suppressed authenticated API refresh, explicit scoped reset and successful invitation re-registration. The existing hosted notice case gains a reset-warning assertion; no previous test is removed, skipped or weakened. No correction to any original case is necessary.

Hosted browser evidence verifies notices before/after registration, invitation rejection, real messaging, SQLite readiness/HSTS/CSP, raw HTTP rejection, real DB loss, stopped identity recovery after reload, invitation admission again, removal of old local history only after explicit user reset, and fresh messaging. See [results](evidence/render-free/hosted-results.json), [recovery screenshot](evidence/render-free/stale-identity-recovery.png) and [new-session screenshot](evidence/render-free/hosted-demo.png). The browser runner deletes only its own isolated test directory; owner LAN data is untouched.

Initial sandbox test/audit attempts encountered blocked loopback listening (`EPERM`) and registry DNS (`EAI_AGAIN`); unrestricted retries passed. An early UI iteration temporarily duplicated the note role; the notice was consolidated without changing the existing test. The new browser runner initially clicked General before asynchronous channel loading completed; an explicit readiness wait fixed the harness. Its initial failure evidence is retained under `evidence/render-free/attempts`, not counted as passing acceptance. Install output includes existing dependency deprecation notices and Vite reports a third-party annotation warning; neither blocks builds, and the audit reports no known vulnerabilities. No dependency upgrade was made for these notices.

## Private secrets and public release review

A fresh 24-byte random invitation was generated directly into ignored `.env.render`, mode **0600**. Its value is neither logged nor committed. For manual setup, copy only that value into Render's private `REGISTRATION_CODE` setting. Blueprint setup instead generates its own private 256-bit secret. Do not publish the code in README, video, evidence, Devpost or a URL. The chosen invitation must reach judges privately.

The release checker additionally detects literal hex registration secrets and `.env.*`/AWS credential filenames inside archives and history. A local self-check confirms the generated secret would be detected if accidentally included, without printing it. Existing literal test invitations/tokens are fixtures, not deployment credentials. `.env.render`, local DBs, WAL files and private TLS test keys remain ignored/outside the release. The remote URL contains no embedded credentials. Git history is retained; no force push, reset, rebase or original commit modification occurred.

Kiro handoff archive remains byte-identical: SHA-256 `5f9bad34f53859534f4a5f5f4101d48ea3ea77f37e285bfe36c2abf0926790fa`. Requirements, design, steering, hook configuration and all earlier evidence remain. The tasks file only adds a truthful continuation note; pending deployment/checkpoint markers remain unchecked. Existing physical evidence remains narrowly owner-reported Fedora/phone messaging and 1/1 delivery; this work does not claim new physical SOS/restart/outbox tests.

The scanner is heuristic, not a proof of secret absence: binary images are not OCR-scanned, remote credentials are not validated, and unmatched formats can be missed. New hosted screenshots were visually inspected and contain fictional identities and no invitation/token fields. Prior evidence and historical metadata/local paths are preserved, not rewritten to fabricate a cleaner history.

## Deployment and manual verification still required

1. Push the reviewed adaptation commit to the already public repository and verify the final public clone/build. No push is included in this preparation commit.
2. Create the **Free** Node service using [the exact dashboard/environment instructions](deployment.md#exact-render-dashboard-configuration). No payment method, disk, paid upgrade, subscription or database service. Use Render's assigned HTTPS origin, not a guessed URL. Retain the app's security controls and verify actual proxy ingress.
3. Test actual HTTPS/WSS with two browser profiles, private invitations, general/DM/SOS flows, headers/origin restrictions and the temporary storage notice. Restart/redeploy only the fictional hosted demo, confirm old identities stop, reload, optionally copy drafts from Backend settings, explicitly reset, re-register with the invitation and send fresh messages. Test sleep/wake and cold-start behavior when practical. The local runner is repeatable with `npm run build` and `node scripts/verify-render-free-browser.mjs` if Chrome is installed.
4. Keep LAN mode on its retained file/volume. Verify local restart using the same DB; never use its private data for public-host reset tests.
5. Supply the tested public URL and private access instructions, finish video/playback/submission verification, then evaluate Checkpoint 32 against the complete checklist. No public service, public URL, video upload or Devpost submission is claimed here.

Render Free can sleep, cold-start, restart unexpectedly, lose all server data, or suspend when allowances are exhausted. It is a fictional-data demonstration, not durable hosted emergency communication. LAN files/volumes remain durable within their documented SQLite/power-loss limits. No cold offline reload/service worker, end-to-end encryption, physical mesh forwarding or guaranteed emergency delivery is added. No Phase 8 work begins.

Required commit: `chore(deployment): support Render free hosted demonstration`. The final response provides the resulting commit hash; evidence and this report are committed together.

# Phase 7 deployment and submission preparation

**Historical preparation report:** the original paid-disk proposal below is superseded by the owner-approved [Render Free adaptation](render-free-completion.md) and current [deployment runbook](deployment.md). Original evidence/results are preserved.

Date: December 3, 2026. Baseline: clean `dd1a448`, 223 tests, Checkpoint 28 approved by owner. Scope: Tasks 29–32 **preparation**, with external hosting, public repository release and submission held for explicit owner approval. No Phase 8 implementation.

## Completed and pending tasks

| Task | Actual status |
| --- | --- |
| 29.1 Production wiring | Clean lockfile install, built single-origin Node/React/API/socket application, native production startup/SQL health and graceful shutdown verified. Persistent-directory creation and production asset/config validation implemented. |
| 29.2 LAN setup | Runbook/README and Fedora firewall checklist prepared. Owner confirmed Fedora laptop–smartphone DM delivery with no internet and a 1/1 receipt on December 3. Automated local LAN-mode acceptance was rerun separately. This does not sign off physical SOS/restart/outbox testing. |
| 29.3 Hosted demonstration | HTTPS/invitation/origin/proxy controls and hosted UI notice implemented; tested behind a real **local self-signed TLS proxy**. **Public provider deployment remains pending**, so this task and parent 29 remain unchecked. |
| 30.1–30.4 Documentation | README, architecture/data/contracts, genuine Kiro usage, deployment/security/limitations documentation completed. |
| 31.1–31.2 Submission preparation | All twelve requested drafts, judge guide, checklist and 2:45 video script prepared. Video recording/upload, public links and actual submission are not complete. |
| 32 Submission-ready checkpoint | **Pending** owner review, approved release/hosting, a tested public HTTPS URL and recorded final materials. Preparation is not represented as publication or submission. |

Kiro requirements/design/steering/hook/source archive, Git history and prior evidence are preserved. Only verified task markers and an honest Phase 7 record are added. The Phase 6 report now records the later owner-performed messaging test while leaving its historical automated JSON/evidence intact.

## Verification

| Check | Actual result |
| --- | --- |
| `npm ci` | Passed from the final lockfile. Initial sandbox native-module/cache failure required an unrestricted retry; it is not an application failure. |
| `npm run typecheck` | Passed. |
| `npm run build` | Passed; existing nonfatal Zod annotation warnings remain. |
| `npm test` | **234 tests pass in 27 files**: 223 retained cases plus ten deployment-security cases and one hosted-notice/navigation case. |
| `npm run lint` | Passed. |
| `npm audit` | Zero reported vulnerabilities. |
| Production LAN browser | **17 acceptance groups**, **28 page/viewport checks**, no runtime exceptions, no external HTTP application requests. Real transport interruption, process kill/restart, native IndexedDB, receipt/SOS recovery, duplicate handling, security boundaries and simulator isolation rerun. |
| Hosted production browser | Actual local HTTPS/WSS proxy, two distinct authenticated contexts, invitation failure/success, before/after notices, message delivery, SQL health, HSTS/CSP, raw HTTP rejection and hidden unfinished navigation pass. This is not a public URL/provider test. |
| Release scan | No detected common credential/private-key patterns in source, reachable text history or 24 preserved archive members; no tracked database/secret filenames. Heuristic limits remain; no OCR or guarantee. |
| `git diff --check` | Passed, including staged files before commit. |
| Container recipe | Final Docker-format image built with Podman. UID 1000, MIT license, production frontend, actual health check, registration/authentication and SQLite persistence across container restart passed. Disposable container/volume removed. |

Evidence is in [evidence/phase7](evidence/phase7): command logs, release scan, native browser results/screenshots and hosted TLS results/screenshot. The local image build required unrestricted Podman access after a sandbox runtime-directory failure; an npm download timeout in container networking was resolved by a host-network retry. The final Docker-format image retains HEALTHCHECK metadata (the initial OCI-format build did not). This is local image verification, not external deployment or an OS-image vulnerability audit.

Raw invitation codes, device tokens, databases, browser profiles and generated TLS keys stay in disposable temporary directories and are not committed.

**One documented existing-test correction:** `client-integration.spec.ts` previously asserted wildcard CORS for an arbitrary LAN origin. The same test now explicitly configures that origin and expects its exact reflection. Its bearer-auth requirement remains. This is required by the requested cross-origin restriction, not deletion or weakening of the 223-case baseline. The Kiro/shared algorithms and existing test assertions outside this policy correction are preserved.

The LAN browser runner retains the optional intelligence route check via its unavailable page, while verifying the actual final navigation elsewhere. The hosted runner explicitly selects General on both profiles before checking delivery; an earlier harness run checked two different selected conversations and is not counted as passing evidence. Code that routes messages was not altered to satisfy that harness issue.

## Security and runtime changes

- Exact origins for HTTP and Engine.IO/WebSocket handshakes; no wildcard. Same-origin LAN default, explicit HTTPS public origin in hosted mode.
- Proxy trust off by default, loopback/configured IPs/CIDRs when enabled; nearest-untrusted IP resolution and trusted forwarded TLS for HTTP and sockets. The existing `proxy-addr` transitive runtime dependency is now directly declared; only its type package is newly added. No new security framework/service is introduced.
- Hosted invite/closed registration, timing-safe code comparison, privately distributed judge invitation and fictional-data notice before and after registration. Device tokens remain per-device, hashed server-side.
- HTTP/connection/control-event budgets, bounded limiter key state, database/message/device/channel/socket limits and visible capacity errors. No silent retention/delete/reset operation.
- CSP, HSTS on secure hosted responses, nosniff, no framing, no-referrer and permissions restrictions; safe malformed-body/internal errors, 8 KiB parser/transport cap and existing stricter 4 KiB message budget.
- Hosted dashboard advertises the configured public HTTPS address rather than the private bind address/port.
- Restrictive directory/file creation, production config/assets validation, health SQL readiness and graceful shutdown deadline. SQLite is retained; no serverless migration.
- Unavailable Emergency Intelligence hidden from final navigation; direct historical route remains honestly unavailable. Development Vite proxies preserve Host so the new same-origin policy works without reintroducing wildcards. Visual identity is preserved.

See [security.md](security.md) for exact limits and risks, [deployment.md](deployment.md) for the full environment table and operational procedures, and [architecture.md](architecture.md) for data/event contracts.

## Recommended hosting and commands

**Proposed:** one Render native Node 22 web service with a paid persistent disk, subject to owner approval of provider and ongoing cost. No paid resource has been created. Equivalent single-host Docker is optional. No multi-instance/worker scaling. Recommended hosted overrides: `MAX_DEVICES=20`, `MAX_CHANNELS=32`, keeping demo stream counts within the client's 64-cursor request limit.

- Build: `npm ci && npm run build`.
- Start: `npm start`.
- Health: `/api/health`.
- Runtime: `NODE_ENV=production`, `HOST=0.0.0.0`, provider `PORT` (default application 4000).
- Storage: mount `/var/data`; set `DB_PATH=/var/data/deadnet/deadnet.sqlite`.
- Hosted: `DEPLOYMENT_MODE=hosted`, exact actual `PUBLIC_ORIGIN=https://APPROVED_HOST`, `REGISTRATION_MODE=invite`, secret `REGISTRATION_CODE` generated privately.
- Proxy: `TRUST_PROXY=true` only after restricting ingress and setting `TRUSTED_PROXIES` to actual controlled proxy addresses/CIDRs. A provider proxy is not assumed to be loopback. The local test verifies loopback proxy behavior, not Render's ingress configuration.
- Origins: only the public origin by default. Add `ALLOWED_ORIGINS` only for a deliberate additional browser origin; never `*`.

Owner must approve provider/cost and GitHub repository name/visibility before account actions. After approval: deploy, test real HTTPS/WSS, verify private invitations and persistent data across redeploy, then publish the actual URL. No placeholder URL is an existing deployment. Exact operator steps and disk/backup requirements are in the deployment runbook.

## Documentation inventory

| File(s) | Purpose |
| --- | --- |
| `README.md` | Branding/tagline, problem/features, current fictional-data screenshots, architecture, three-command judge setup, production/LAN/hosted instructions, testing, owner evidence, simulator, Kiro, limits, roadmap/license. |
| `docs/architecture.md` | Components, authentication, database design, REST/socket contracts, lifecycle, sync/outbox, topology/BFS and testing, with source/spec references. |
| `docs/deployment.md` | Proposed architecture/provider, complete env table, TLS/proxy/volume/health/start/stop/backup/capacity procedures and explicit approval gates. |
| `docs/security.md` | Implemented protections, trusted-LAN model, plain HTTP/no E2EE, secure-context/PWA limits, public-demo/retention/resource limitations. |
| `docs/kiro-usage.md` | Genuine Kiro contribution, source/commit/archive references, Codex continuation and attribution limits. |
| `docs/submission/project-description.md`, `inspiration.md`, `what-it-does.md` | Public submission narrative drafts; category Frankenstein, factual scope. |
| `how-we-built-it.md`, `challenges.md`, `accomplishments.md`, `what-we-learned.md`, `whats-next.md`, `kiro-usage-summary.md` | Build story, actual fixes, lessons/limits and future roadmap. All under `docs/submission/`. |
| `judge-testing-guide.md`, `demo-video-script.md`, `submission-checklist.md` | Judge flows, 165-second recording plan and unchecked external gates. All under `docs/submission/`. |
| `Dockerfile`, `.dockerignore`, `.env.example` | Optional reproducible non-root image and safe configuration template; no secrets/data shipped. |
| `scripts/check-release.py`, `verify-phase7-browser.mjs`, `verify-phase7-hosted.mjs`, `verify-phase7-container.mjs` | Repeatable audit, isolated native/TLS browser acceptance and disposable container persistence check. |

## GitHub readiness and evidence scope

MIT license, package lock, root `.kiro` specs/steering/hook and necessary source are tracked. The handoff archive retains its original SHA-256 `5f9bad34f53859534f4a5f5f4101d48ea3ea77f37e285bfe36c2abf0926790fa`. Ignore rules include SQLite WAL/SHM sidecars and private keys. Docker excludes live data, secrets and evidence archives. Release scanning covers text/history/archive contents and filenames without printing matching values. The prepared root README screenshots and representative older evidence were visually inspected: fictional callsigns/test messages, loopback addresses and abbreviated device IDs, no visible credentials.

This is a targeted review, not proof that every binary image has been OCR-scanned or that every possible secret format is detected. Existing commit authorship metadata and local paths in historical test logs remain intact; owner approval is required for public release. No Git history rewrite, push, repository visibility change or publication occurred. The owner's described physical screenshots have not been fabricated or replaced with automated images; original files can be attached after owner approval.

## Remaining limitations and external tasks

- Owner-performed **physical messaging** is confirmed separately. Physical SOS, restart recovery and offline outbox replay remain unconfirmed; the broader checklist stays unchecked.
- No public HTTPS deployment/redeploy/proxy/disk test or public URL. Real provider TLS/proxy trust, volume permissions and judge access require post-approval checks.
- No video recording/upload, final public repository or Devpost submission. The owner-supplied deadline is Dec 4, 2026, 11 PM WAT; the owner must verify official rules and final submission requirements.
- No service worker/cold offline reload, E2EE, token expiry/revocation, verified identities, emergency-service integration, guaranteed delivery, reserved SOS storage or scale/penetration/WCAG certification.
- Public data must remain fictional; operator retention/backup/deletion policy and provider edge limits remain necessary. Application caps are not a complete DoS defense. SQLite/WAL needs physical disk headroom; receipt repair is not optimized for long histories.
- Optional classification/PWA/local AI/peer-to-peer work remains Phase 8 and has not begun.

## Commit and approval boundary

Prepared commit message: `docs(deployment): prepare DEADNET for public release and Kiroween submission`. This report and evidence are committed together; the final response supplies the resulting hash. No external deployment/release/submission is performed. The required next owner decisions are hosting provider/cost approval and approval of the public repository name/visibility and release content.

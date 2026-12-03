# DEADNET: Kiro → Codex transition and Checkpoint 23

Date: December 3, 2026 (Africa/Lagos). Scope: Phase 4 only; Phase 5 has not started.

## Attribution and preserved evidence

The owner reports that Kiro credits ran out during Phase 4 after Phases 1–3 were completed and verified. Codex inspected the requirements, design, task plan, all three steering files, test hook, frontend/backend/shared source, Git history, and working tree before continuing. There is no Kiro execution transcript in this repository that identifies its final tool call, so the precise last Kiro action cannot be established. The stopping boundary below is established from repository evidence rather than invented agent history.

HEAD at handoff was `a1ea674` (`feat(backend): implement DEADNET real-time communication server`). Earlier milestones include `ce098af` (shared core), `55a3972` (Phase 1 verification), and `0abb723` (scaffold). The `.kiro` assets were already tracked in those commits. Codex has not reset Git, discarded changes, deleted Kiro files, or rewritten commits.

Incoming tracked modifications were `package-lock.json`, `packages/frontend/package.json`, and `packages/frontend/src/index.css`. Incoming untracked directories were `packages/frontend/src/components/`, `lib/`, `pages/`, and `state/`. These contained 16 implementation files. The live `App.tsx` still rendered the Phase 1 scaffold, and all Phase 4 checkboxes were unchecked. No new Phase 4 frontend tests existed; the existing palette tests predated this work.

An exact copy of the incoming frontend source, dependency manifests/lockfile and task plan is retained in [the handoff archive](evidence/kiro-phase4-incoming.tar.gz). SHA-256: `5f9bad34f53859534f4a5f5f4101d48ea3ea77f37e285bfe36c2abf0926790fa`. Extract to a separate directory for comparison, not over the working tree. The archive includes the original incomplete code, even where Codex subsequently repaired it. Requirements, design, steering and hooks remain in their original locations; only verified task completion markers and an attribution note were added to the task plan.

## Exactly what was left at the handoff

| Task | Incoming evidence and status |
|---|---|
| 16.1 | Partial: approved palette, reduced-motion CSS and UI primitives existed; components were unverified. |
| 16.2 | Partial: sidebar/mobile shell existed but was unreachable from App; Tailwind switched at 768 instead of strictly above 768. |
| 16.3 | Partial: UUID, socket, API and IndexedDB drafts existed. Schema/type naming collided, identity used an invalid key path, and identity writes supplied no key. |
| 17.1–17.2 | Partial: registration and reset screens existed, but were unreachable and identity persistence was broken. Auth rejection did not schedule the explicit retries needed for three failures. |
| 18.1–18.3 | Partial: channel/DM views and composer existed. The app did not mount them; normal live messages were never durably stored, and sender history could be lost after an acknowledgement. |
| 18.4 | Pending: safe-rendering component/property tests absent. |
| 19.1–19.4 | Partial drafts: outbox, pending receipts and sync client existed. Queue allocation was not transactional, reconnect paths overlapped, live history was not persisted, sync did not reconstruct SOS alerts, and a temporary head rejection allowed later messages to pass it. |
| 20 | Partial: dashboard existed with real API calls, but was unreachable, refreshed every five seconds, lacked session-send statistics and had no active health probe. |
| 21 | Partial: SOS UI existed. Alerts were displayed before their SOS-store write completed, missed SOS did not reach the alert list through sync, and human confirmations were not restored consistently. |
| 22 | Partial: settings existed but was unreachable. Backend switching/reset and async state isolation were unverified. |
| 23 | Pending: no frontend integration/component suite or verified working application. |

No complete Phase 4 task could honestly be marked verified at handoff. The original design tokens and considerable UI draft work were retained and completed.

## Baseline verification

| Command | Result before repairs |
|---|---|
| `npm run build` | Failed in frontend TypeScript, primarily the conflicting IndexedDB schema/database types and invalid store options. Shared/backend built. |
| `npm run typecheck` | Failed on the same incomplete frontend code. |
| `npm run lint` | Failed: eight errors (unused declarations and nonexistent React Hooks lint-rule suppressions). |
| `npm test` | Sandbox attempt: 106 passing, 49 skipped, six local-port errors. Unrestricted localhost rerun: **155/155 passing in 18 files**. |

The sandbox port failures were environmental and are not represented as application test failures. Tests use only ephemeral localhost servers, fake IndexedDB and in-process data; they do not depend on internet services.

## Completed implementation

- Mounted the existing React pages under an instance-scoped provider with seven hash routes, startup/registration handling, visible errors and accessible backend settings before registration. Future-phase pages remain explicit placeholders.
- Preserved `#0B0F14`, `#151C26`, `#FF7849`, `#EF4444`, and `#22C55E`, Lucide icons, restrained command-centre layout, prototype framing and reduced-motion CSS. Corrected the desktop breakpoint to 769px.
- Repaired IndexedDB and added the specified `meta` store and stream/sequence/status indexes. The draft's extra `settings` store is retained for compatibility. Database v2 upgrades without deleting identity or message stores. Each canonical backend origin has its own database; tokens live only in IndexedDB.
- Made outbox allocation transactional across engine instances/tabs; queue order survives reloads. Every outgoing channel/DM/SOS is validated and persisted before transmission. Flush awaits each durable acknowledgement. Lost acknowledgements retain the same identifier; permanent errors remain failed and visible; rate limits/server failures retain the queue head for retry. Successful acknowledgement atomically moves the entry into persistent sent history.
- Unified live/sync receive persistence: history, contiguous cursors and pending automatic receipts commit before rendering/acknowledging. Shared merge logic deduplicates history. Sync discovers authorized streams, pages to a fixed initial watermark, drains interleaved live events, and retries pending receipts. Reconnect recovery precedes outbox flush; periodic retry repairs transient failures while still connected.
- Reconstructed missed SOS from the actual backend's `sos:global` messages. Alerts persist before display and are deduplicated/ordered by server sequence; critical alerts remain prominent until human confirmation. Human confirmation is separate from automatic delivery, persists across reloads and can be retried idempotently. Offline human confirmation controls require reconnection.
- Restored cached channel/device lists for offline composition, persisted delivery counts/status, isolated async instance updates, and implemented username change, scoped backend switch and scoped reset.
- Added active local `/api/health` probes and event-driven statistics, including messages sent this browser session. Internet availability remains unknown/unverified; browser online status is a separate hint. No external availability probes or hosted fonts/CDNs were introduced.

## Actual backend contracts and narrow compatibility changes

The implementation follows existing source contracts where the prose design differs: registration posts `{ username }` and receives a server-generated device ID/token; handshake sends `{ deviceId, token }`; submissions use `id`, `streamId`, `kind` and `sequenceNumber`; sync uses `streams: [{ streamId, cursor }]` and returns `streams` plus `discover`; DM history is `/api/dms/:otherDeviceId/history`; human acknowledgement sends `broadcastId`. Channel join/create use existing REST endpoints. Reconnecting after membership changes refreshes Socket.IO rooms; a stream with no local history begins full sync at cursor 0 rather than assuming a complete baseline.

Two additive backend changes were needed: bearer-authenticated cross-origin API/Socket.IO support makes Settings' backend-address switch usable in a browser, and send acknowledgements now include durable recipient counts (also on duplicate retries). Authorization, validation, rate limits, SQLite transactions and existing event names remain enforced. CORS does not enable cookie credentials. Selected addresses must be trusted; HTTPS pages cannot call an HTTP backend due to browser mixed-content restrictions.

The frontend now declares its own Socket.IO runtime dependency. A compatible `ws ^8.23.1` override resolves the audit finding inherited through Socket.IO's pinned client dependency. No forced Socket.IO downgrade was applied. Frontend TypeScript uses `composite: false` because its no-emit check includes cross-package integration helpers; backend/shared remain buildable packages.

## Checkpoint verification

Final command output is retained under `docs/evidence/phase4-*.txt`.

- `npm run build`: passed for all three workspaces.
- `npm run typecheck`: passed for all three workspaces.
- `npm run lint`: passed with no errors.
- `npm test`: **185 passing tests in 22 files**, including **32 frontend tests** and all **153 original shared/backend tests**. The original two frontend palette tests remain included.
- Property 5: 100 generated outbox sequences, ordered submission and durable removal. Property 14: 100 generated hostile-text render cases. Additional tests cover lost acknowledgements, concurrent queue allocation, instance reset/isolation, receipts, sync gaps/watermarks/live buffering, registration persistence, repeated auth rejection, delivery status, settings, SOS ordering and actual backend integration.
- Dependency installation after the `ws` override reported **zero vulnerabilities**; `npm ls ws` resolves the affected client to 8.23.1.
- Real headless Chrome against the production Express build: registration, health-driven connectivity, message send and history after reload, SOS confirmation/submission; no JavaScript runtime exceptions. Computed background was `rgb(11, 15, 20)`. At 767/768px sidebar was hidden/menu visible; at 769px sidebar was flex/menu hidden. No horizontal overflow at those widths. These browser checks supplement jsdom's structural CSS assertions. The final subsequent change keyed the already-tested live buffer explicitly by stream and sequence; the complete automated suite and build/typecheck/lint were rerun after that change.

## Remaining issues and scope limits

- Build emits two nonfatal Rollup warnings about third-party Zod comment annotations. They do not prevent production output, typechecking or tests.
- Physical two-device LAN testing, real browser disconnect/recovery on multiple devices, mobile touch/accessibility review and production HTTPS hosting still need the manual checks below. Automated localhost tests are not evidence of physical LAN performance or guaranteed emergency delivery.
- Phase 4 supports cached history and composition in an already loaded app when the backend disappears. A cold reload while the asset server is unreachable requires the later optional service-worker work; no PWA/offline-shell claim is made here.
- Cross-tab receipt retries are idempotent at the backend. Multiple network acknowledgement transmissions remain possible; no exactly-once network claim is made.
- Network topology and Survival Simulator remain Phase 5 placeholders. Classification remains Phase 8. Phase 6 acceptance testing, Phase 7 deployment/submission documentation and later tasks have not been marked complete.
- This prototype has no end-to-end encryption, does not contact emergency services and cannot guarantee delivery. LAN HTTP exposes traffic to sufficiently privileged local observers; hosted demonstrations require HTTPS.

## Manual testing instructions

1. With Node 22+, run `npm install`, `npm run build`, then `npm start` from the root. Default server is port 4000; configure `HOST=0.0.0.0`, `PORT`, `DB_PATH` and `DEPLOYMENT_MODE=lan` as needed. For development use `npm run dev` and open port 5173.
2. Open the server's LAN URL in two separate browser profiles/devices. Register distinct callsigns. Confirm dashboard counts, local connectivity and the independent UNKNOWN / UNVERIFIED internet indicator.
3. Open Messages, exchange general-channel messages, select the other device for a DM, and create/join another channel. Confirm sender/timestamp/status and delivered/recipient counts. Reload both browsers: identities and histories should remain.
4. Keep the app open and stop the backend. Compose several messages and an SOS. They must appear queued, remain readable and persist in IndexedDB. Restart with the same SQLite path: queued entries should flush in composition order, missed history should return without duplicate rows, and delivery counts should update after recipient persistence.
5. Send critical and life-threatening SOS alerts in both directions. Confirm server-sequence order, sender/timestamp, persistent emergency styling and the unacknowledged badge. Human confirmation must reduce the local badge and survive reload. Sending SOS must not wait for classification.
6. In Settings, rename the callsign, switch to a second reachable backend origin and register there, then switch back. Original identity/history/outbox must remain scoped to the original server. Reset only disposable test data: the confirmation must clear the selected instance and return to registration without clearing the other instance.
7. Test an invalid stored token using DevTools on disposable data. After three AUTH_INVALID responses the app must offer reset. Verify a merely unreachable server does not discard identity/history.
8. At widths 767, 768 and 769px, verify mobile menu/menu close/navigation and desktop sidebar. Review at a phone width too. Ensure keyboard focus, content wrapping, status colours and prototype notices are legible.
9. Check Network Map/Survival Simulator/Emergency Intelligence: they must identify their pending phases. Do not interpret them as completed topology, real mesh networking or classification.

Checkpoint 23 is the stopping point for this continuation. No new Git commit or deployment was made by Codex.

# Implementation Plan: DEADNET

## Overview

Implementation plan for DEADNET, an offline-first emergency communication platform (React/TypeScript frontend, Node.js 22/Express/Socket.IO backend, SQLite, IndexedDB, Zod, Vitest + fast-check). Priorities: all P0 requirements land in Phases 1-6; P1 in Phase 8 and as non-blocking add-ons; P2 strictly time-permitting before the Dec 4, 2026 deadline. Every task is small, independently testable, and carries priority, dependencies, expected implementation, acceptance criteria, requirement references, and verification commands.

Implementation language: **TypeScript** (per the design document's explicit stack).

---

## Tasks

### Phase 1: Project Initialization

- [ ] 1. Project scaffold and repository foundation
  - [x] 1.1 Create npm workspace monorepo
    - Root `package.json` with `workspaces: ["packages/*"]`, `engines.node >= 22`, `.nvmrc` (Node 22), `.gitignore`, run a single `npm install` to produce the root `package-lock.json`.
    - Verify: `npm ci` succeeds from a clean clone.
    - _Requirements: 19.7_

  - [x] 1.2 Configure TypeScript for all packages
    - Root `tsconfig.base.json` (strict mode, ES2022, moduleResolution bundler), per-package `tsconfig.json` extending it, project references between `shared` → `backend`/`frontend`.
    - Verify: `npm run typecheck` passes with empty workspace.
    - _Requirements: 19.7_

  - [x] 1.3 Create Shared package skeleton
    - `packages/shared/` with `src/` (types, schemas, pure logic placeholders), build script, exported entry index.
    - Verify: `npm run build -w @deadnet/shared` emits JS + d.ts.
    - _Requirements: 17.3_

  - [x] 1.4 Create Backend package skeleton
    - `packages/backend/` with `src/` (routes, socket, db, limiter directories as stubs), Express health server on `PORT` from env, `.env.example` (`HOST`, `PORT`, `DB_PATH`, `DEPLOYMENT_MODE`, optional `OLLAMA_URL`).
    - Verify: `npm run dev -w @deadnet/backend` starts and `GET /api/health` returns 200.
    - _Requirements: 15.1_

  - [x] 1.5 Create Frontend package skeleton
    - `packages/frontend/` with Vite 5 + React 18 + TypeScript + Tailwind CSS, minimal App shell, dev proxy to backend port.
    - Verify: `npm run dev -w @deadnet/frontend` serves the shell.
    - _Requirements: 15.2_

  - [x] 1.6 Initialize Git and add MIT license
    - `git init`, initial commit of scaffold, `LICENSE` (MIT), ensure `package-lock.json` is tracked and `.env` ignored.
    - Verify: `git log` shows first commit containing LICENSE and lockfile.
    - _Requirements: 20.1, 20.5_

  - [x] 1.7 Create Kiro steering documents and testing hook
    - `.kiro/steering/product.md`, `tech-stack.md`, `project-structure.md`; `.kiro/hooks/test-on-save` (PostFileSave/PostToolUse command running the affected package's Vitest suite); commit immediately.
    - Verify: steering files tracked in Git from the first commits, hook file valid JSON.
    - _Requirements: 20.4, 20.5, 21.1_

  - [x] 1.8 Add build and development scripts
    - Root scripts: `build`, `dev`, `test` (Vitest `--run`), `typecheck`, `start` (production backend). Vitest + fast-check installed as workspace dev dependencies.
    - Verify: `npm test -- --run` exits 0 on an empty suite.
    - _Requirements: 17.1, 17.4, 19.7_

- [x] 2. Checkpoint - Phase 1 complete
  - Ensure `npm ci && npm run build && npm test -- --run` all pass, ask the user if questions arise.

---

### Phase 2: Shared Core

- [ ] 3. Shared types, constants, and validation schemas
  - [x] 3.1 Define core types and constants
    - Severity Levels (`info|warning|critical|life-threatening` + `unknown`), Message Status (`queued|sent|delivered|failed|simulated`), Device, Message, Channel, DeliveryRecord, StreamId types, palette constants.
    - Acceptance: types compile and are exported from package index.
    - Verify: `npm run typecheck`.
    - _Requirements: 1.1, 3.3, 6.1, 11.1_

  - [x] 3.2 Implement Zod validation schemas
    - `MessageSubmissionSchema` (content 1-2000 chars, payload ≤ 4 KB), `SosSubmissionSchema` (severity enum, content, manual-override fields, required clientTimestamp), registration, username-change, sync-request, ack schemas.
    - Acceptance: schema rejects invalid severity, empty content, > 2000 chars; accepts valid messages.
    - Verify: unit tests `npx vitest --run packages/shared/src/schemas`.
    - _Requirements: 6.1, 6.8, 14.1, 14.2, 14.3_

  - [x] 3.3 Implement canonical stream identifiers
    - `streamIdFor(kind, participants)` producing `channel:{id}`, `dm:{sortedA}:{sortedB}` (lexicographically sorted), `sos:global`.
    - Acceptance: both DM participants derive the identical key for any input order.
    - Verify: unit tests with sorted/unsorted device-ID pairs.
    - _Requirements: 3.1, 4.2, 18.1_

- [ ] 4. Shared pure logic
  - [x] 4.1 Implement `dedupeMessages`
    - Pure dedup by Message Identifier, retaining an input instance, used by broker and client.
    - _Requirements: 8.4, 8.5, 18.5_

  - [x] 4.2 Implement `advanceCursor`
    - Contiguous-cursor computation: largest `n` such that 1..n all received; never decreases; handles new-join baselines.
    - _Requirements: 4.2, 8.6_

  - [x] 4.3 Implement `mergeSyncBatch` and live-merge buffer logic
    - Idempotent merge of history + batch + buffered live messages keyed by sequence.
    - _Requirements: 8.4, 8.11_

  - [x] 4.4 Implement `computeRoute` (BFS)
    - Shortest path on the simulation graph: valid path, no repeated nodes, `null` when disconnected.
    - _Requirements: 10.3, 10.4_

  - [x] 4.5 Implement `applyRateLimit`
    - Sliding-window limiter (messaging 60/min/device, SOS 10/min/device, registration 10/min/origin), pure state transition.
    - _Requirements: 14.6, 14.7, 14.8_

  - [~] 4.6 `orderSosBySequence` DONE; `classifyReport` deferred to Phase 8 (Task 30)
    - _Status: `orderSosBySequence` implemented and property-tested in 5.12; deterministic classifier deferred to Phase 8._
    - Rule-based severity/category classification with `unknown` + human-review flag fallback; SOS ordering helper.
    - _Requirements: 11.1, 11.2, 11.7, 18.2_

- [ ] 5. Property-based tests for Shared core (P0 — Requirement 17.1 is MVP-critical, so these are mandatory)
  - [x] 5.1 Property test: Deduplication (Property 1, validates Req 8.4, 8.5, 8.8, 14.5, 18.5)
  - [x] 5.2 Property test: Synchronization merge idempotence + no loss by sequence (Properties 2-3, validates Req 8.3, 8.4, 8.5, 18.4)
  - [x] 5.3 Property test: Cursor monotonicity and contiguity (Property 4, validates Req 4.2, 8.6)
  - [x] 5.4 Property test: Outbox order preservation and durable removal (Property 5, validates Req 3.5, 7.6, 8.10)
  - [x] 5.5 Property test: Idempotent submission with ownership (delivered in Phase 3: messaging.spec.ts duplicate/conflict/hijack tests)
  - [x] 5.6 Property test: Acknowledgement durability and idempotent retry (delivered in Phase 3: acks-sync.spec.ts)
  - [x] 5.7 Property test: Routing validity, disconnection resilience, recomputation determinism (Properties 8-10, validates Req 10.2, 10.3, 10.4)
  - [deferred->Phase 8 (classifier)] 5.8 Property test: Classifier determinism, safe default, override precedence, SOS independence (Properties 11-13, validates Req 6.2, 11.1, 11.2, 11.6, 11.7)
  - [x] 5.9 Property test: Validation round trip and safe rendering (Property 14, validates Req 14.2, 14.3, 14.4)
  - [x] 5.10 Property test: Authorization filtering — `canAccessStream` predicate (Property 15, validates Req 5.1, 5.2, 8.3)
  - [x] 5.11 Property test: Rate limiting determinism and visible SOS rejection (Property 16, validates Req 14.6-14.9)
  - [x] 5.12 Property test: SOS ordering and exactly-once rendering (Property 17, validates Req 18.1, 18.2, 18.5, 18.6)
  - [x] 5.13 Property test: Atomic sequence integrity (delivered in Phase 3: database.spec.ts contiguous-sequence + rollback tests)
  - All: fast-check, min 100 iterations, no network access, tagged `Feature: deadnet, Property {n}`.
  - Verify: `npm test -- --run` exits 0.

- [x] 6. Checkpoint - Shared core complete
  - Ensure all Shared property and unit tests pass, ask the user if questions arise.

---

### Phase 3: Backend

- [ ] 7. Backend foundation
  - [x] 7.1 Express + Socket.IO server with static serving and error envelope
    - Single process: REST API, Socket.IO, production frontend static serving from one origin; uniform error envelope `{ error: { code, message } }`; env config (`HOST`, `PORT`, `DB_PATH`, `DEPLOYMENT_MODE`).
    - Verify: `npm run dev -w @deadnet/backend`; `GET /api/health` 200; unknown route returns envelope.
    - _Requirements: 15.1, 15.2, 3.9_

  - [x] 7.2 SQLite schema and initialization
    - better-sqlite3 (WAL): `devices`, `channels`, `memberships`, `messages` (UNIQUE `(stream_id, sequence_number)` + index), `delivery_records` (composite PK), `sos_broadcasts`, `stream_state` (PK `stream_id`); default `general` channel at startup; full restore on restart.
    - Verify: unit test creating the DB and asserting constraints; restart test reopens and finds state.
    - _Requirements: 4.1, 7.3, 7.4_

  - [x] 7.3 Atomic persistence transaction
    - One transaction: read/advance `stream_state`, insert message, insert delivery records; ack emitted only after commit; crash-injection test shows rollback leaves no partial state.
    - Verify: integration test with injected failure mid-transaction.
    - _Requirements: 3.1, 7.3, 8.1 (Property 18)_

  - [x] 7.4 Connection authentication middleware
    - Socket.IO handshake validates `{ deviceId, token }` against SHA-256 `token_hash`; invalid/unknown token → `connect_error` `AUTH_INVALID`; token never logged or returned.
    - Verify: unit tests for valid/invalid/unknown tokens.
    - _Requirements: 2.5, 2.6, 2.7, 2.8, 14.10_

- [ ] 8. Device registration and identity (P0)
  - [x] 8.1 Registration endpoint and token issuance
    - `POST /api/register`: validate username (1-32 chars, non-empty), issue 32-byte `crypto.randomBytes` token, store SHA-256 hash, return `{ deviceId, token }`; rate-limited 10/min/origin.
    - Verify: REST tests — valid registration, invalid usernames rejected, rate limit enforced.
    - _Requirements: 2.1, 2.2, 2.3, 2.10, 14.6_

  - [x] 8.2 Authenticated reconnection
    - Validate stored device record and token hash on reconnect; resume identity; three consecutive failures handled client-side (reset offer, task 17.2).
    - Verify: socket tests — valid reconnect resumes identity, wrong token rejected.
    - _Requirements: 2.5, 2.6, 2.7, 2.8_

  - [x] 8.3 Username change endpoint
    - `POST /api/username`: token-verified, no new deviceId/token, validation of new name.
    - Verify: REST test with valid and invalid tokens.
    - _Requirements: 2.9, 5.4_

- [ ] 9. Channels (P0)
  - [x] 9.1 Channel endpoints and membership
    - `GET/POST /api/channels` (non-empty, unique, ≤ 64 chars), `channel:join`/`channel:leave`, memberships idempotent, `channel:created` broadcast; non-members rejected from channel messages with descriptive error.
    - Verify: REST + socket tests for creation, duplicate name, membership enforcement.
    - _Requirements: 4.1, 4.3, 4.5_

  - [x] 9.2 History baseline and watermark
    - `GET /api/channels/:id/history?after=&limit=`: bounded recent window ordered by sequence plus current server watermark; client sets cursor to contiguous max, or 0 → full sync.
    - Verify: unit tests with seeded sequences including gaps.
    - _Requirements: 4.2_

- [ ] 10. Messaging pipeline (P0)
  - [x] 10.1 `message:submit` handling and broadcast
    - Validate schema, rate limit, atomic transaction (Req 3.1), broadcast to channel/DM recipients best-effort after commit, ack `{ status: 'sent', sequence }` within 500 ms test conditions, delivery records created per intended recipient.
    - Verify: integration test with two connected sockets, 1 KB payload.
    - _Requirements: 3.1, 3.2, 3.7, 3.9, 3.10_

  - [x] 10.2 Idempotent submission with ownership
    - Known `messageId`: same sender + identical payload → original ack, no rebroadcast; different sender or conflicting payload → `ID_CONFLICT`.
    - Verify: tests for all three branches, repeated submissions.
    - _Requirements: 8.8, 8.13, 14.5_

  - [x] 10.3 Direct messaging and authorization
    - DM routing only to sender + target; store for offline target; `GET /api/dms` returns only conversations where requester is sender or target; third-party requests rejected.
    - Verify: authorization tests with three devices.
    - _Requirements: 3.2, 5.1, 5.2, 5.3_

- [ ] 11. SOS broadcasts (P0)
  - [x] 11.1 `sos:submit` persistence and distribution
    - `SosSubmissionSchema` validation (invalid severity rejected with descriptive error), atomic transaction on `sos:global`, distribution to all connected devices within 500 ms test conditions, `manual_override` never downgraded.
    - Verify: socket tests — valid SOS delivered, invalid severity rejected, override preserved.
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.8_

  - [x] 11.2 Human SOS acknowledgement
    - `sos:acknowledge` recorded per device; unacknowledged counts derivable for `critical`/`life-threatening`.
    - Verify: socket test — ack reduces count, repeat ack idempotent.
    - _Requirements: 6.6, 6.7_

- [ ] 12. Acknowledgements and synchronization (P0)
  - [x] 12.1 Durable recipient acknowledgements
    - `ack:received` → transactional update of `delivery_records.acknowledged_at` (composite PK idempotent); `message:status` `delivered` to sender only after durable record.
    - Verify: repeat-ack test asserts single durable write and delivered reported once.
    - _Requirements: 3.7, 8.7_

  - [x] 12.2 Scoped synchronization with watermark
    - `sync:request` returns messages with `cursor < sequence ≤ watermark` captured at request start, only for authorized streams (membership, DM participation, `sos:global`); DM/channel leak test with third-party device.
    - Verify: integration tests — gap recovery, watermark bounding, unauthorized stream exclusion.
    - _Requirements: 8.3, 8.12, 5.1, 5.2, 18.4_

- [ ] 13. Rate limiting and presence (P0)
  - [x] 13.1 Rate limiter wiring
    - `applyRateLimit` integrated for registration (10/min/origin), messaging (60/min/device), SOS (10/min/device); `ratelimit:rejected { reason }` emitted; SOS rejections explicit and user-visible.
    - Verify: tests driving 61 messages and 11 SOS in a minute.
    - _Requirements: 14.6, 14.7, 14.8, 14.9_

  - [x] 13.2 Multi-socket presence and topology events
    - In-memory `deviceId → Set<socketId>`; `device:connected` on empty→non-empty, `device:disconnected` only on last socket close.
    - Verify: test opening two sockets for one device, closing one — no disconnect event.
    - _Requirements: 2.11, 9.2_

- [x] 14. Backend integration test suite
  - [x]* 14.1 Supplementary backend edge-case tests
    - Additional validation, error-envelope, and restart-restore edge cases beyond the per-task tests above.
    - Verify: `npm test -- --run`.
    - _Requirements: 7.4, 14.3, 17.2_

- [x] 15. Checkpoint - Backend complete
  - Ensure all backend unit and integration tests pass, ask the user if questions arise.

---

### Phase 4: Frontend

- [x] 16. Frontend foundation
  - [x] 16.1 Dark command-centre design system
    - Tailwind config with palette: bg `#0B0F14`, surface `#151C26`, accent `#FF7849`, emergency `#EF4444`, connected `#22C55E`; base components (`StateChip`, `PrototypeLabel`, `EmptyState`, `ErrorState`, `Modal`).
    - Verify: component tests render palette classes; `PrototypeLabel` present.
    - _Requirements: 13.4, 1.4_

  - [x] 16.2 Responsive navigation
    - `NavSidebar` > 768 px, collapsible mobile menu ≤ 768 px, routes for Overview, Messages, SOS Centre, Network Map, Emergency Intelligence, Survival Simulator, Settings.
    - Verify: Testing Library tests at 767/768/769 px.
    - _Requirements: 13.1, 13.2, 13.3_

  - [x] 16.3 Socket client and IndexedDB stores
    - Socket.IO client with `auth` field, backoff reconnection; `idb` stores: `identity` (per-origin), `messages`, `outbox` (`queue_order` key), `cursors`, `pending_acks`, `sos_acknowledgements`, `meta`; UUID v4 helper with non-secure-context fallback.
    - Verify: unit tests of store round-trips (fake-indexeddb) and UUID generation in non-secure mode.
    - _Requirements: 2.4, 7.1, 7.2, 8.1, 15.6_

- [x] 17. Registration and identity UI (P0)
  - [x] 17.1 Initial Registration form
    - Username input with client-side validation (empty/whitespace/ > 32 chars rejected), submit → deviceId + token persisted in IndexedDB scoped to Backend Instance origin.
    - Verify: component tests for validation and persistence.
    - _Requirements: 2.1, 2.2, 2.4, 2.10_

  - [x] 17.2 Reconnection bypass and reset offer
    - Stored identity → skip form, authenticated reconnect; three consecutive `AUTH_INVALID` → offer to discard identity and restart registration; backend-address change switches instance scope.
    - Verify: tests simulating valid stored identity and repeated auth failures.
    - _Requirements: 2.5, 2.13, 2.12_

- [x] 18. Messaging UI (P0)
  - [x] 18.1 Channel and DM conversation views
    - Conversation list, channel join, user-list click → DM via `streamIdFor('dm', …)`, messages rendered with sender, timestamp, status.
    - Verify: component tests with seeded messages.
    - _Requirements: 3.3, 4.4_

  - [x] 18.2 Composer with universal outbox persistence
    - Every composed message persisted to outbox as `queued` before transmission (online or offline); send triggers flush.
    - Verify: test composes offline and asserts outbox entry exists with `queue_order`.
    - _Requirements: 3.4, 7.5_

  - [x] 18.3 Status and per-recipient delivery rendering
    - `queued → sent → delivered/failed` transitions on events; channel/broadcast messages show delivered-count vs recipient-count.
    - Verify: component tests driving status events.
    - _Requirements: 3.3, 3.6, 3.8, 7.6_

  - [x]* 18.4 Safe-rendering component tests
    - Generated content with angle brackets, `<script>` fragments, handler syntax renders as literal text, no executable HTML/JS, brackets preserved.
    - Verify: `npx vitest --run packages/frontend` safe-rendering suite.
    - _Requirements: 14.4_

- [x] 19. Synchronization and offline client (P0)
  - [x] 19.1 Cursor tracking and sync request
    - Per-stream contiguous cursors in IndexedDB; on restore send `sync:request` with all cursors; history-baseline cursor set on new channel join.
    - Verify: unit tests using `advanceCursor` + store mocks.
    - _Requirements: 4.2, 8.2, 8.4_

  - [x] 19.2 Outbox flush in composition order
    - After authenticated reconnect and SOS subscription (before flush), submit queued messages in `queue_order`, awaiting each durable ack; remove entry only after ack; `failed` on permanent rejection; duplicates acknowledged but not re-rendered.
    - Verify: integration test with two devices and deliberate duplicate submission.
    - _Requirements: 3.5, 3.6, 8.5, 8.9, 8.10_

  - [x] 19.3 Pending recipient acknowledgements
    - Persist `pending_acks` before sending `ack:received`; retry on every reconnection until confirmed.
    - Verify: test killing the connection between persist and send.
    - _Requirements: 7.8, 8.6, 8.7_

  - [x] 19.4 Live merge receive buffer
    - Per-stream buffer keyed by sequence holding live messages during in-flight sync; merge via `mergeSyncBatch`; no skip or double render.
    - Verify: unit test interleaving live arrivals with a sync batch.
    - _Requirements: 8.11_

- [x] 20. Overview dashboard (P0)
  - Live statistics (connected devices, channels, session messages, SOS count) updating within 1 s of events; separate Local Server Connectivity (probe-driven, Connected/Emergency colours) and Internet Availability (informational, default unknown/unverified, no external requests) indicators; Experimental Prototype Label.
  - Verify: component tests with mocked socket events.
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 15.7_

- [x] 21. SOS Centre (P0)
  - Alert list ordered by sequence, prominent persistent emergency-colour alert with severity/sender/timestamp, unacknowledged badge for `critical`/`life-threatening`, human acknowledgement action, SOS persist-to-IndexedDB before display.
  - Verify: component tests with ordered/unordered and duplicate SOS inputs.
  - _Requirements: 6.5, 6.6, 6.7, 18.2, 18.3_

- [x] 22. Settings (P0)
  - Username edit (authenticated), backend address change (instance-scoped identity/history switch), identity reset (clear identity + history → registration), version and prototype label display.
  - Verify: component tests with mocked stores.
  - _Requirements: 12.1, 12.2, 12.3, 12.4_

- [x] 23. Checkpoint - Frontend complete
  - Ensure all frontend component and integration tests pass, ask the user if questions arise.

---

### Phase 5: Network Intelligence

- [x] 24. Network Map (P0)
  - React Flow topology: one node per connected device (username, short deviceId, status colour), updates within 1 s of `device:connected`/`device:disconnected`, distinct Simulated Node styling + legend stating they are not physical devices, LAN address display, real/simulated distinction in all modes.
  - Verify: component tests feeding topology events; legend assertion.
  - _Requirements: 9.1, 9.2, 9.3, 9.4, 19.4_

- [x] 25. Survival Simulator (P0)
  - [x] 25.1 Simulation graph and node controls
    - Client-side graph disjoint from real topology; add/remove Simulated Nodes; interactive disconnect controls triggering route recomputation.
    - Verify: unit tests around graph state transitions.
    - _Requirements: 10.1, 10.2_

  - [x] 25.2 Simulated message delivery with route animation
    - `computeRoute` between connected nodes; animated hop-by-hop delivery; undeliverable when disconnected; alternative route when available.
    - Verify: component/unit tests with connected, disconnected, and rerouted graphs.
    - _Requirements: 10.3, 10.4_

  - [x] 25.3 Simulation labels
    - All simulated activity labeled `simulated`; never presented as physical mesh.
    - Verify: component test asserts label on every simulated element.
    - _Requirements: 10.5, 19.4_

- [x] 26. Checkpoint - Network intelligence complete
  - Ensure topology and simulator tests pass, ask the user if questions arise.

---

### Phase 6: Integration and Verification

- [x] 27. End-to-end integration tests (P0 verification of the whole system; these are the acceptance tests for the MVP)
  - [x] 27.1 Two-device LAN communication
    - Two simulated browser clients against an ephemeral SQLite backend: registration, channel messaging, DM, delivery within 500 ms test conditions.
    - _Requirements: 3.1, 3.2, 19.1_

  - [x] 27.2 Offline queuing
    - Compose while backend unreachable → outbox `queued` → backend restored → flush in order → `sent`.
    - _Requirements: 3.4, 3.5, 7.5, 15.5_

  - [x] 27.3 Reconnection and gap recovery
    - Disconnect mid-conversation, reconnect, sync by cursor, no gaps, no unauthorized streams, live merge of in-flight messages.
    - _Requirements: 8.1, 8.2, 8.3, 8.11_

  - [x] 27.4 Duplicate message handling
    - Duplicate submissions and duplicate deliveries render exactly once; duplicates still acknowledged.
    - _Requirements: 8.4, 8.5, 8.8_

  - [x] 27.5 SOS delivery and human acknowledgement
    - SOS persisted before distribution, rendered once, ordered by sequence, acknowledged, badge count updates.
    - _Requirements: 6.3, 6.4, 6.5, 6.7, 18.1, 18.2, 18.5_

  - [x] 27.6 Direct-message authorization
    - Third device cannot read or sync another pair's DM stream.
    - _Requirements: 5.1, 5.2, 8.12_

  - [x] 27.7 Server restart persistence
    - Kill and restart backend; channels, devices, history, `stream_state`, SOS history restored; clients re-synchronize.
    - _Requirements: 7.4, 8.2_

  - [x] 27.8 Responsive interface verification
    - Automated 768 px breakpoint checks across all seven pages; offline state keeps composition usable.
    - _Requirements: 13.1, 13.2, 13.3, 15.5_

  - All: run via `npm test -- --run`; no network access; non-zero exit on failure.
  - _Requirements: 17.1, 17.2, 17.4_

- [x] 28. Checkpoint - MVP verified
  - Ensure the full integration suite passes end-to-end, ask the user if questions arise.

---

### Phase 7: Deployment and Documentation

- [x] 29. Production build and deployment modes (P0)
  - [x] 29.1 Production build wiring
    - `npm run build` produces the frontend bundle served by Express from one origin; `npm start` boots the production server with env config.
    - Verify: clean clone → `npm ci && npm run build && npm start` → browse to `HOST:PORT`.
    - _Requirements: 15.1, 15.2, 19.7_

  - [x] 29.2 Local LAN Mode setup
    - `DEPLOYMENT_MODE=lan` on a LAN machine; devices reach the backend over plain HTTP; Network Map shows the LAN address; no external requests.
    - Verify: manual two-device LAN smoke test documented in README.
    - _Requirements: 15.1, 15.3, 19.1_

  - [x] 29.3 Hosted Demonstration Mode
    - `DEPLOYMENT_MODE=hosted` behind mandatory HTTPS (reverse proxy); frontend shows internet-present notice stating LAN Mode is the intended offline deployment; simulated-functionality labels active in all modes.
    - Verify: hosted-mode UI flag test.
    - _Requirements: 19.2, 19.3, 19.4_

- [x] 30. Documentation (P0)
  - [x] 30.1 README
    - Installation, run, test instructions for local network setup; three-command judge setup.
    - _Requirements: 20.2, 19.6_

  - [x] 30.2 Architecture documentation
    - Frontend/Backend/Shared packages, data flows, stream identifiers, sequence numbers, sync model.
    - _Requirements: 20.3_

  - [x] 30.3 Kiro usage documentation
    - Spec, steering documents, agent hooks.
    - _Requirements: 20.4_

  - [x] 30.4 Security and limitation documentation
    - Trusted-LAN Model, no end-to-end encryption, advisory classification, secure-context limits for Service Worker/PWA on LAN IPs, 500 ms latency targets as measurable goals not guarantees.
    - _Requirements: 14.11, 18.7, 20.6, 16.6_

- [x] 31. Submission materials (P0)
  - [x] 31.1 Demo script and video script
    - Demonstration script covering LAN mode, SOS, offline queue, simulator, hosted mode.
    - _Requirements: 19.6_

  - [x] 31.2 Judge testing instructions and submission checklist
    - Feature overview, setup instructions, checklist verifying all P0 requirements demonstrable.
    - _Requirements: 19.6_

- [ ] 32. Checkpoint - Submission ready
  - Ensure docs, build, and submission materials are complete and committed, ask the user if questions arise.

---

### Phase 8: Optional Enhancements (P1/P2 — only after the P0 MVP is stable)

- [ ] 33. Deterministic emergency classification and Emergency Intelligence (P1)
  - `POST /api/reports` using the Deterministic Classifier (no network); `unknown` + human review list in the SOS Centre; advisory severity presented as editable suggestion with Manual Override precedence; classification outside the SOS delivery path; optional Ollama call with 5 s timeout and fallback.
  - Verify: unit + property tests (Properties 11-13); SOS flow unaffected with classifier disabled.
  - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7, 11.8, 11.9_

- [ ] 34. PWA support (P1)
  - [ ] 34.1 Web App Manifest and Service Worker
    - Manifest with DEADNET name, palette colours, icons; service worker caching frontend assets with fully-fetched-before-activate rule; core features unaffected when absent.
    - Verify: SW registration test where supported; core suite passes with SW disabled.
    - _Requirements: 16.1, 16.2, 16.3, 16.5, 15.4_

  - [ ] 34.2 Offline application shell
    - Cached shell + cached IndexedDB history when disconnected with SW active.
    - _Requirements: 16.4_

- [ ] 35. Additional Kiro hooks (P1)
    - Quality-check hook on saved source files; documentation-update reminder hook on structure changes.
    - Verify: hook JSON valid, fires on save.
    - _Requirements: 21.2, 21.3_

- [ ] 36. Ollama Local AI integration (P2, time-permitting)
  - `OLLAMA_URL` classification under Requirement 11 constraints; MVP meets all P0 without it.
  - _Requirements: 22.2, 22.3_

- [ ] 37. WebRTC peer-to-peer transport (P2, time-permitting)
  - Additional transport beneath existing messaging/sync/SOS semantics.
  - _Requirements: 22.1, 22.3_

---

## Notes

- Priorities: tasks without a P1/P2 marker are P0. P1 items (33, 34, 35) and P2 items (36, 37) must never block P0 completion before Dec 4, 2026.
- The Phase 2 property tests (5.1-5.13) and Phase 6 integration tests (27.1-27.8) are deliberately **not** marked optional: Requirement 17 is P0 and Phase 6 is the user-mandated MVP verification. Only genuinely supplementary test tasks (14.1, 18.4) carry the `*` optional marker.
- Implementation order follows the dependency graph below; each task assumes its dependencies are complete.
- Verification commands: `npm ci`, `npm run build`, `npm test -- --run`, `npm run typecheck`, `npm start`. Long-running dev servers (`npm run dev`) are started manually by the user, never by the agent.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "1.3", "1.4", "1.5", "1.6", "1.7", "1.8"] },
    { "id": 1, "tasks": ["2"] },
    { "id": 2, "tasks": ["3.1", "3.2", "3.3"] },
    { "id": 3, "tasks": ["4.1", "4.2", "4.3", "4.4", "4.5", "4.6"] },
    { "id": 4, "tasks": ["5.1", "5.2", "5.3", "5.4", "5.5", "5.6", "5.7", "5.8", "5.9", "5.10", "5.11", "5.12", "5.13"] },
    { "id": 5, "tasks": ["6"] },
    { "id": 6, "tasks": ["7.1", "7.2"] },
    { "id": 7, "tasks": ["7.3", "7.4"] },
    { "id": 8, "tasks": ["8.1"] },
    { "id": 9, "tasks": ["8.2", "8.3", "9.1"] },
    { "id": 10, "tasks": ["9.2", "10.1"] },
    { "id": 11, "tasks": ["10.2", "10.3", "11.1"] },
    { "id": 12, "tasks": ["11.2", "12.1"] },
    { "id": 13, "tasks": ["12.2", "13.1", "13.2"] },
    { "id": 14, "tasks": ["14.1"] },
    { "id": 15, "tasks": ["15"] },
    { "id": 16, "tasks": ["16.1", "16.2", "16.3"] },
    { "id": 17, "tasks": ["17.1", "18.1"] },
    { "id": 18, "tasks": ["17.2", "18.2", "18.3"] },
    { "id": 19, "tasks": ["18.4", "19.1"] },
    { "id": 20, "tasks": ["19.2", "19.3", "19.4", "20"] },
    { "id": 21, "tasks": ["21", "22"] },
    { "id": 22, "tasks": ["23"] },
    { "id": 23, "tasks": ["24", "25.1"] },
    { "id": 24, "tasks": ["25.2", "25.3"] },
    { "id": 25, "tasks": ["26"] },
    { "id": 26, "tasks": ["27.1", "27.2", "27.3", "27.4", "27.5", "27.6", "27.7", "27.8"] },
    { "id": 27, "tasks": ["28"] },
    { "id": 28, "tasks": ["29.1"] },
    { "id": 29, "tasks": ["29.2", "29.3", "30.1", "30.2", "30.3", "30.4"] },
    { "id": 30, "tasks": ["31.1", "31.2"] },
    { "id": 31, "tasks": ["32"] },
    { "id": 32, "tasks": ["33", "34.1", "35"] },
    { "id": 33, "tasks": ["34.2", "36"] },
    { "id": 34, "tasks": ["37"] }
  ]
}
```


## Codex continuation record — December 3, 2026

Kiro completed and verified Phases 1–3 and left an uncommitted, incomplete Phase 4 frontend draft. Codex continued that draft after the owner reported exhausted Kiro credits. Phase 4 tasks 16–23 and deferred Property 5/task 5.4 are marked complete only after build, typecheck, lint and 185 automated tests passed (32 frontend; 153 shared/backend), plus production Chrome registration, persistence, SOS and responsive-breakpoint checks. Phase 5 was not started. Existing historical completion markers outside this scope are preserved.

See `docs/phase4-codex-transition.md` for the evidence-based handoff boundary, original-source archive, actual backend-contract differences, verification results, limitations and manual testing instructions. This record attributes the continuation honestly; it does not imply Kiro performed Codex's work.


## Phase 5 Codex continuation — December 3, 2026

Following approval of Phase 4 at commit `1d22c53`, Codex implemented and verified Tasks 24–26. The live React Flow map uses authenticated presence and server-mediated links; the isolated simulator reuses Shared BFS with six-node normal, relay-failure and partition demonstrations. Build, typecheck, lint and 213 tests pass (all original 185 plus 28 Phase 5 tests); npm audit reports zero vulnerabilities. Production Chrome verifies real multi-tab presence, both graph controls, all three scenarios, in-flight rerouting, mobile/reduced-motion behavior and unchanged real-message stores. Screenshots and results are preserved under `docs/evidence/phase5/`; implementation details and demonstration instructions are in `docs/phase5-completion.md`.

This continuation stops at Checkpoint 26. No later-phase tasks were marked complete.


## Phase 6 Codex verification — December 3, 2026

Following owner approval through Phase 5 commit `6763fd8`, Codex completed and verified Tasks 27.1–27.8 and the automated acceptance boundary at Checkpoint 28. All 213 existing tests remain, with 10 focused regressions added (223 passing tests in 26 files). Build, typecheck, lint, dependency audit (zero vulnerabilities) and whitespace checks pass. The production Chrome runner verifies three isolated authenticated browser contexts, actual transport loss/backend process kill and restart, durable queue/receipt recovery, DM and membership authorization, all SOS levels, human confirmation, SQLite rollback, security boundaries, 28 page/viewport combinations and simulator isolation. Source, results and screenshots are linked from `docs/phase6-completion.md` and `docs/evidence/phase6/`.

Task 27.1 uses the specified simulated browser clients against an isolated local backend. **At Checkpoint 28, physical two-device Wi-Fi testing had not yet been reported by the owner**; the broader checklist remained unchecked. The subsequent owner-confirmed physical messaging test is recorded in the Phase 7 update below and the updated completion report. Cold offline reload is unsupported without a service worker. Checkpoint 28 records automated MVP acceptance, not physical LAN sign-off or public deployment readiness. No Phase 7 or Phase 8 task is marked complete by this continuation. Existing Kiro specifications, steering, hooks, archives and prior evidence are preserved.


## Phase 7 Codex preparation — December 3, 2026

After owner approval of Checkpoint 28 (`dd1a448`), Codex prepared single-process Node/SQLite deployment, strict origin/proxy/HTTPS/invitation boundaries, bounded demo resources, security headers, readiness and graceful lifecycle handling. Native production LAN and local TLS/WSS browser verification pass; 234 automated tests pass (223 retained cases plus 11 focused deployment/UI cases). One existing wildcard-CORS expectation was corrected to an explicitly configured origin and documented in `docs/phase7-preparation.md`.

Tasks 29.1–29.2, 30.1–30.4 and 31.1–31.2 are verified preparation/documentation work. The owner confirmed Fedora laptop–smartphone direct messaging without internet on December 3, including a 1/1 receipt. This narrow physical test does not confirm physical SOS, backend restart or outbox recovery; historic automated evidence is preserved separately. README/runbooks, genuine Kiro attribution, all twelve submission drafts, the 2:45 video script and release evidence are complete as preparation.

Task 29.3 is prepared and locally tested but remains unchecked until a real public HTTPS deployment is approved and verified. Parent 29 and Checkpoint 32 remain unchecked: provider/cost approval, public repository release, real deployment checks and final recorded/public submission materials are outstanding. No Devpost submission, public deployment, paid resource, Git history rewrite or Phase 8 implementation occurred. See `docs/phase7-preparation.md` for actual results, environment/deployment instructions, security limitations and approval gates.


## Phase 7 Render Free adaptation — December 3, 2026

The owner approved Render Free Web Service, a $0 hosting budget, public GitHub repository `deadnet`, default branch `main`, and no paid disk/subscription. Codex adapted the existing single-process SQLite application for explicitly temporary hosted storage while retaining durable Local LAN file storage. Hosted notices identify possible identity/history loss on instance restart or sleep. Rejected hosted identities stop authentication retries, retain cached drafts until explicit reset, survive reload in recovery state and require an invitation to register again. The free Blueprint contains no paid resource or disk. No Kiro source, specifications, steering, hooks, archived evidence or Git history was discarded.

The original 234 tests are retained with five focused additions (239 passing cases); deployment/recovery and LAN production verification are detailed in `docs/render-free-completion.md`. The existing remote is anonymously verified public on `main`. **Task 29.3, parent 29 and Checkpoint 32 remain unchecked:** actual public Render HTTPS/WSS, ingress trust, hosted reset/wake behavior and final public submission artifacts still require verification. Provider/repository decisions are approved, not awaiting repeat approval. This continuation does not implement Phase 8 or claim a deployed public service.


## Phase 7 final public proxy review — December 3, 2026

The owner deployed the public application at `https://deadnet-6tzb.onrender.com` and supplied runtime evidence for HTTPS forwarding through 10.x and exact loopback. The targeted list `10.0.0.0/8,127.0.0.1/32` is verified without relaxing HTTPS/Origin/authentication/rate controls. Actual public invitation admission, authenticated HTTP/WSS, general messaging, private DM delivery/receipt, authorized history and reconnect/sync pass. The registration UI is owner-confirmed and hosted UI mode tests remain passing. Tasks 29.3 and parent 29 are now marked complete on that evidence, retaining prior build/LAN verification.

All 249 previous tests remain, with one production diagnostic-retirement regression (250 passing cases). Production ignores a stale enabled diagnostic flag; a real built-process smoke test verifies zero proxy diagnostic records with HTTP/socket controls intact. Deploy the final revision to apply that retirement; live dashboard state/current revision is not inferred from public responses. Kiro assets, archives and prior evidence remain unchanged.

Checkpoint 32 stays unchecked: final diagnostic-retirement revision deployment/fresh public setup, private judge invitation delivery, final recorded/public video and official submission-ready field/rule review still need confirmation. Actual Devpost submission is a separate action. See `docs/phase7-final-review.md` and the submission checklist for evidence, trust assumptions and outstanding materials. No Phase 8 work begins.

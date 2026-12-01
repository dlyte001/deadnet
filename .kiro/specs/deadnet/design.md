# Design Document

## Overview

This document presents the technical design for DEADNET, an offline-first emergency communication platform for local networks. It is the design phase of the requirements-first workflow for feature "deadnet". The design addresses all 22 approved requirements with their priority levels. It is a design document only; no application code has been written.

DEADNET is an **experimental prototype**. The design never claims certified emergency communication, actual physical mesh networking, or guaranteed emergency delivery. Real-time broadcast delivery is **best-effort**; reliability is achieved through persistent history and synchronization, not through exactly-once network transmission. All simulated functionality is visually and semantically distinct from real device communication.

### Goals and Non-Goals

**Goals**

- Deliver all P0 requirements within a solo-project hackathon timeline (deadline Dec 4, 2026).
- Provide reliable at-least-once delivery with at-most-once rendering via deduplication, canonical `stream_id`-scoped sequence numbers, and contiguous synchronization cursors.
- Run entirely on a reachable local server with no internet access, external AI APIs, or paid services (Requirement 15). Core functionality performs no external network requests.
- Expose deduplication, routing, synchronization, sequence-number, and acknowledgement logic as pure functions in the Shared package for property-based testing (Requirement 17).
- Deploy as a single Express server process serving the built frontend, REST API, and Socket.IO endpoints from one origin, configurable through `HOST`, `PORT`, `DB_PATH`, and a deployment-mode setting.

**Non-Goals**

- Real physical mesh networking. The Survival Simulator is a simulation on a separate graph (Requirement 10).
- End-to-end encryption. The Trusted-LAN Model is documented instead; this MVP explicitly does not implement end-to-end encryption and the limitation is documented (Requirements 14, 20).
- Exactly-once network transmission. Delivery is at-least-once over the wire; exactly-once **rendering** per device is achieved by combining synchronization recovery with client-side deduplication.
- Guaranteed emergency delivery. The 500 ms distribution target is a measurable performance goal, not a guarantee (Requirement 18.7).
- WebRTC transport and Ollama Local AI in the MVP. Both are P2 optional enhancements (Requirement 22).

### Decisions

| Decision | Rationale |
|---|---|
| Node.js 22 + npm workspaces, single root `package-lock.json` | Node 22 is the current LTS; better-sqlite3 v12+ ships Node 22 prebuilt binaries, and Socket.IO 4 / Express 4 / Vite 5 all support it. npm is preinstalled, avoiding an extra toolchain; one lockfile at the repo root keeps installs reproducible. |
| Socket.IO as transport | Built-in reconnection, acknowledgement, and room semantics match the messaging and channel requirements. |
| Canonical `stream_id` per stream (`channel:{id}`, `dm:{a}:{b}`, `sos:global`) with DM participant identifiers lexicographically sorted | A single string key identifies every stream on both client and server; sorting guarantees both DM participants derive the identical key without server coordination. |
| Per-stream monotonic sequence numbers, not timestamps | Timestamps are untrustworthy across clocks; sequence numbers enable gap-free synchronization (Requirement 8). |
| Atomic SQLite transaction around sequence assignment, message persistence, and delivery-record creation | Prevents partial writes under crash or concurrent submission; the acknowledgement is only sent after the transaction commits. |
| Universal outbox: every outgoing message is persisted in IndexedDB before transmission, online or offline, and removed only after durable server acknowledgement | Makes the send path uniform and crash-safe; idempotent submission makes retries harmless. |
| Token-based device identity, hashed at rest | Registration once, authenticated reconnection, impersonation resistance (Requirements 2, 14). |
| Pure-function core logic in Shared | Enables property-based testing with fast-check without network or I/O (Requirement 17.3). |
| SQLite on the server, IndexedDB on the client | Simple, zero-config persistence that survives restarts (Requirement 7). |
| Presence tracked per device across multiple sockets | Multi-tab correctness; a device is disconnected only after its last active socket closes. |
| Plain-HTTP LAN compatibility for identifiers and core features | Message and device identifiers are generated without secure-context-only browser APIs; Service Worker / PWA are optional enhancements only. |

## Architecture

### Overview

The system is a modular TypeScript monorepo with three packages: Frontend, Backend, and Shared. All real-time communication flows through the Backend over Socket.IO. The Shared package contains types, validation schemas (including the SOS submission schema), and pure logic (deduplication, routing, synchronization, sequence numbers, acknowledgements, classification) used by both sides.

```mermaid
flowchart LR
    subgraph Client A
        FA[React Frontend]
        IDA[(IndexedDB - messages, outbox, cursors, pending acks)]
    end
    subgraph Client B
        FB[React Frontend]
        IDB[(IndexedDB)]
    end
    subgraph Server[Backend - Node.js 22 / Express]
        API[Express REST API]
        IO[Socket.IO Gateway]
        AUTH[Connection Auth + Presence Tracker]
        VAL[Schema Validation]
        RL[Rate Limiter]
        DEDUP[Idempotency / Ownership Check]
        TX[Atomic Tx - assign seq, persist, create delivery records]
        CLS[Deterministic Classifier]
        SYNC[Sync Service - authorized streams, watermark]
    end
    SH[Shared Package - types, schemas, pure logic]
    DB[(SQLite)]
    SH -.used by.-> FA
    SH -.used by.-> Server
    FA <-->|Socket.IO + REST| API
    FB <-->|Socket.IO + REST| API
    API --> IO
    IO --> AUTH --> VAL --> RL --> DEDUP --> TX --> DB
    TX --> DB
    SYNC --> DB
    CLS --> SH
```

### Deployment Architectures

**Local LAN Mode (P0, Requirement 19.1)** — the Backend runs on a machine with a LAN-reachable address (e.g. `http://192.168.x.x:3000`), configured via `HOST` and `PORT`. Devices connect from browsers on the same network over plain HTTP. No internet access is required after installation, and core features (registration, messaging, synchronization, SOS) never depend on browser APIs that require a secure context: message and device identifiers are generated with a UUID v4 implementation that falls back to a non-secure-context random source, so registration and messaging work fully on plain-HTTP LAN addresses. The Network Map page displays the address others use to reach the Backend (Requirement 9.4).

**Hosted Demonstration Mode (P0, Requirement 19.2)** — the Backend runs on an internet-reachable host **behind HTTPS, which is mandatory in this mode** (Service Worker and PWA support also require it, Requirement 19.5). The Frontend shows a notice that internet connectivity is present and Local LAN Mode is the intended offline deployment (Requirement 19.3). HTTPS is terminated by a reverse proxy (e.g. Caddy) in front of the single Express server.

## Components and Interfaces

### Component Responsibilities

**Frontend (React 18, TypeScript, Vite, Tailwind CSS)**

- Renders the seven pages (Requirement 13.1): Overview, Messages, SOS Centre, Network Map, Emergency Intelligence, Survival Simulator, Settings.
- Manages device identity in IndexedDB scoped to Backend Instance origin (Requirement 2.4). Identifier generation uses a UUID v4 helper that does not require a secure context.
- Persists messages, the universal outbox, synchronization cursors, pending recipient acknowledgements, and SOS acknowledgement state in IndexedDB (Requirements 7, 18).
- Persists **every** outgoing message in the outbox before transmission (whether the Backend is reachable or not) and removes it only after the server's durable persistence acknowledgement.
- Renders all user content as text (Safe Rendering, Requirement 14.4); legitimate angle brackets in message text remain visible as literal text.
- Runs the Survival Simulator entirely client-side on a separate simulation graph (Requirement 10).
- Displays connectivity using two independent indicators: **Local Server Connectivity** (backend reachability, actively probed) and **Internet Availability** (informational only, shown as "unknown / unverified" unless independently established). `navigator.onLine` is displayed as an unverified browser hint, never trusted as proof of backend reachability or of real internet access (Requirements 1.5, 15). Core functionality performs no external network requests.

**Backend (Node.js 22, Express, Socket.IO)**

- Serves the production frontend as static assets from a single origin (Requirement 15.2).
- Handles registration, token issuance/validation, username changes, and connection authorization (Requirement 2).
- Tracks presence per device across multiple concurrent socket connections (multi-tab); a `device:disconnected` topology event is emitted only when the device's last active socket closes.
- Validates every socket event and API request against Shared schemas, including an explicit validated SOS submission schema with a required severity field (Requirements 11, 14.1).
- For each accepted message: checks idempotent submission (existing Message Identifier must be owned by the authenticated sender, otherwise the submission is rejected as a conflict), then within **one atomic SQLite transaction** assigns the per-`stream_id` sequence number, persists the message, and creates delivery records; the acknowledgement is sent only after commit (Requirements 3, 8).
- Real-time broadcast is best-effort; correctness relies on persistent history plus cursor-based synchronization for recovery.
- Serves synchronization scoped to streams the requesting device is authorized to access, bounded by a server-side sequence watermark, merged safely with concurrent live delivery (Requirement 8).
- Records recipient acknowledgements durably and idempotently before reporting delivered (Requirement 8.3, 8.7); repeated `ack:received` transmissions are accepted.
- Enforces rate limits per device and per origin (Requirements 14.6-14.8).
- Runs the Deterministic Classifier; optionally the Ollama Local AI outside the critical SOS path (Requirement 11).

**Shared (TypeScript library)**

- Types and constants (Severity Levels, Message Status, `stream_id` grammar).
- Zod validation schemas for every wire payload, including `SosSubmissionSchema` (severity enum, content, optional manual-override fields) and `MessageSubmissionSchema`.
- Pure functions: `dedupeMessages`, `mergeSyncBatch`, `computeRoute` (BFS), `advanceCursor`, `applyRateLimit`, `classifyReport`, `orderSosBySequence`, `streamIdFor(kind, participants)`, all suitable for property-based testing (Requirement 17.3).

### Communication and Data Flow

```mermaid
sequenceDiagram
    participant D as Device A (Frontend)
    participant B as Backend
    participant R as Device B (Frontend)
    D->>D: compose, persist to outbox (always)
    D->>B: message:submit (id, streamId, content, senderId, token)
    B->>B: validate schema, rate limit
    B->>B: idempotency: messageId known?
    alt known and owned by sender
        B-->>D: ack (sent, original sequence), no rebroadcast
    else known but not owned / payload conflicts
        B-->>D: ack (failed, CONFLICT)
    else new
        B->>B: ATOMIC TX: read/advance stream_state, insert message, insert delivery records
        B-->>D: ack (sent, sequence) after commit
        D->>D: remove from outbox (durable ack received)
        B->>R: message:new (best-effort)
        R->>R: dedupe, persist IndexedDB, advance cursor, queue pending ack
        R-->>B: ack:received (messageId, streamId, cursor)
        B->>B: idempotent durable update of Delivery Record
        B-->>D: status (delivered)
    end
```

Outbox path: the Frontend stores every composed message in IndexedDB with status `queued` before any transmission attempt. When the Backend is (or becomes) reachable, it performs Authenticated Reconnection, subscribes to the SOS stream first (Requirement 8.9), requests synchronization per stream by cursor, then flushes the outbox in composition order, awaiting each durable persistence acknowledgement before submitting the next; a message is deleted from the outbox only after that acknowledgement (Requirements 8.10, 3.4-3.5).

## Technology Implementation

| Layer | Technology | Notes |
|---|---|---|
| Runtime | Node.js 22 (LTS) | Supported through April 2027; required by `engines` field. |
| Workspaces | npm workspaces, single root `package-lock.json` | One lockfile at the repo root; `npm ci` for reproducible installs. better-sqlite3 v12+ ships Node 22 prebuilt binaries, so `node-gyp` compilation is not required on major platforms. |
| Frontend | React 18, TypeScript, Vite 5 | SPA served by Express; no external CDNs or internet-hosted fonts (Requirement 15.2). |
| Styling | Tailwind CSS | Implements the approved command-centre palette. |
| Visualization | React Flow | Topology Graph for real devices and Simulated Nodes (Requirement 9). |
| Icons | Lucide React | Lightweight icon set. |
| Backend | Express 4 | Serves API and static frontend from one process/origin. |
| Realtime | Socket.IO 4 | Rooms = channels; acknowledgements = message acks; auto-reconnect with backoff (Requirement 8.1). Broadcast is best-effort; history + sync provide recovery. |
| Server DB | SQLite via better-sqlite3 ^12 (WAL mode) | Synchronous, zero-config, durable; atomic transactions for sequence assignment + persistence + delivery records. `DB_PATH` is configurable. |
| Client DB | IndexedDB via idb | Thin promise wrapper, no schema tooling needed. |
| Validation | Zod | Schemas live in Shared; used on both sides (Requirement 14.1); explicit SOS submission schema with severity field. |
| Tests | Vitest + fast-check | Property-based tests for all Correctness Properties (Requirement 17.1). |
| Tokens | Node `crypto.randomBytes` | 32-byte tokens, SHA-256 hashed at rest (Requirement 14.10). |
| UUIDs | `crypto.randomUUID` with non-secure-context fallback (`Math.random`-seeded v4 generator) | Message and device identifiers must be generatable on plain-HTTP LAN pages, which lack secure-context-only APIs. |

Dependency count is deliberately minimal: no ORM (raw SQL via better-sqlite3), no Redis, no message queue, no Docker requirement. This keeps the hackathon scope achievable (Implementation Constraints: avoid unnecessary architectural complexity).

## Data Models

### Stream Identification

Every stream is identified by a canonical `stream_id` string with exactly three grammar productions:

- `channel:{channelId}` — a channel stream, e.g. `channel:5`.
- `dm:{deviceIdA}:{deviceIdB}` — a Direct Message stream, where the two Device Identifiers are **lexicographically sorted** so both participants derive the same key without coordination, e.g. `dm:0a1b...:f3e9...`.
- `sos:global` — the single global SOS stream.

`streamIdFor(kind, participants)` in Shared is the pure constructor; all persistence, cursors, and sync requests key on `stream_id`.

### SQLite Schema

```mermaid
erDiagram
    DEVICES ||--o{ MEMBERSHIPS : joins
    CHANNELS ||--o{ MEMBERSHIPS : has
    DEVICES ||--o{ MESSAGES : sends
    DEVICES ||--o{ DELIVERY_RECORDS : receives
    MESSAGES ||--o{ DELIVERY_RECORDS : tracked-by
    DEVICES ||--o{ SOS_BROADCASTS : sends
    STREAM_STATE ||--o{ MESSAGES : sequences
    DEVICES {
        TEXT device_id PK
        TEXT username
        TEXT token_hash
        INTEGER registered_at
        INTEGER last_seen_at
    }
    CHANNELS {
        INTEGER channel_id PK
        TEXT name UNIQUE
        INTEGER created_at
    }
    MEMBERSHIPS {
        INTEGER channel_id FK
        TEXT device_id FK
        INTEGER joined_at
    }
    MESSAGES {
        TEXT message_id PK
        TEXT stream_id "channel:N | dm:a:b | sos:global"
        INTEGER channel_id FK "null unless kind=channel"
        TEXT sender_device_id FK
        TEXT recipient_device_id "null unless kind=dm"
        TEXT kind "channel|dm|sos"
        TEXT content
        INTEGER sequence_number "unique per (stream_id, sequence_number)"
        INTEGER created_at
    }
    DELIVERY_RECORDS {
        TEXT message_id FK
        TEXT device_id FK
        INTEGER acknowledged_at "null until ack"
    }
    SOS_BROADCASTS {
        TEXT message_id FK
        TEXT severity
        INTEGER manual_override
        TEXT acknowledged_by "JSON device list"
    }
    STREAM_STATE {
        TEXT stream_id PK "channel:N | dm:a:b | sos:global"
        INTEGER last_sequence
    }
```

**Tables, constraints, and indexes**

- `devices`: `device_id` (UUID v4, PK), `username` (1-32 chars, unique per instance), `token_hash` (SHA-256 hex, unique), timestamps. Index on `token_hash` for reconnection lookups.
- `channels`: `channel_id` PK, `name` unique, non-empty, max 64 chars (Requirement 4.3). A default channel `general` is created at startup (Requirement 4.1). Channel metadata only; message routing uses `stream_id`.
- `memberships`: composite PK `(channel_id, device_id)`. Joining is idempotent.
- `messages`: `message_id` (client-generated UUID, PK) gives idempotent submission (Requirements 8.8, 14.5); `stream_id` (canonical, NOT NULL); `kind` discriminator (channel/dm/sos); **UNIQUE constraint on `(stream_id, sequence_number)`** enforced by the schema, with an index on `(stream_id, sequence_number)` for range scans; `content` max 2000 chars; payload max 4 KB enforced before insert (Requirement 14.2).
- `delivery_records`: composite PK `(message_id, device_id)`; `acknowledged_at` null until durable Recipient Acknowledgement (Requirement 8.7). Index on `device_id, acknowledged_at` for "undelivered for device X" sync queries.
- `sos_broadcasts`: `message_id` FK to messages, severity enum validated against the SOS submission schema, `manual_override` flag that the Backend never downgrades (Requirement 6.2), and per-device human acknowledgement state (Requirement 6.7, distinct from delivery acks, see Message Reliability).
- `stream_state`: `stream_id` TEXT PK (replacing `channel_id`); `last_sequence` is the highest assigned sequence in that stream. Restored on restart (Requirement 7.4). Rows are created lazily on first message per stream, including `sos:global` and each `dm:{a}:{b}` pair.

### Atomic Persistence Transaction

Sequence assignment, message insertion, and delivery-record creation happen inside **one** SQLite transaction:

```ts
const tx = db.transaction((m: ValidatedMessage) => {
  const last = getStreamState(m.stream_id) ?? 0;
  const seq = last + 1;
  insertMessage({ ...m, sequence_number: seq });
  for (const r of intendedRecipients(m)) insertDeliveryRecord(m.message_id, r);
  upsertStreamState(m.stream_id, seq);
  return seq;
});
```

better-sqlite3 transactions are synchronous, so concurrent submissions cannot interleave; the UNIQUE `(stream_id, sequence_number)` constraint is the backstop. The `sent` acknowledgement is emitted to the sender only after the transaction commits. A crash before commit leaves no partial state (WAL + transaction atomicity, Requirement 7.4).

### IndexedDB Stores

Database `deadnet` (one per Backend Instance origin, keyed by origin in the store names or an `instance` field):

- `identity`: key `origin` → `{ username, deviceId, token }` (Requirement 2.4).
- `messages`: key `message_id`; indexes on `stream_id`, `sequence_number` per stream, and `status` (Requirement 7.1).
- `outbox` (universal): key local monotonic `queue_order` assigned at composition; value = composed message with status `queued`. **Every** outgoing message — including messages composed while the Backend is reachable — is written here before transmission and removed only after the durable server persistence acknowledgement (Requirement 3.4-3.5).
- `cursors`: key `stream_id` → highest contiguously durably received sequence number (Requirement 8.2).
- `pending_acks`: key `message_id` → recipient acknowledgement awaiting server confirmation. Written before `ack:received` is sent, deleted only on server ack; retried on every reconnection. Repeated transmissions are safe (idempotent server update).
- `sos_acknowledgements`: key `message_id` → human acknowledgement state (Requirement 6.7).
- `meta`: settings, backend address, instance origin (Requirement 12).

## API and Socket.IO Design

### REST Endpoints (Express)

| Method | Path | Purpose | Auth |
|---|---|---|---|
| POST | `/api/register` | Initial Registration: username → deviceId + token | none (rate-limited 10/min/origin, Req 14.6) |
| GET | `/api/channels` | List channels with recent history pointers | token |
| POST | `/api/channels` | Create channel (validate name, Req 4.3) | token |
| GET | `/api/channels/:id/history?after=&limit=` | Paged history by sequence number (Req 4.2) | token + membership |
| GET | `/api/dms?peer=` | DM history for requesting device only (Req 5.1) | token |
| POST | `/api/username` | Change username (Req 2.9) | token |
| POST | `/api/reports` | Emergency Report → advisory classification (Req 11.1) | token |
| GET | `/api/health` | Backend reachability probe | none |

All responses use a uniform error envelope `{ error: { code, message } }`.

### Socket.IO Events

Connection handshake: client passes `{ deviceId, token }` in the `auth` field; the Backend validates the token hash before accepting the connection (Requirements 2.5-2.8). Invalid tokens receive `connect_error` with code `AUTH_INVALID`; after three consecutive rejections the Frontend offers identity reset (Requirement 2.13). Multiple concurrent sockets for the same device are all accepted; presence updates only on the first connect and the last disconnect of that device.

Client → Server (all validated against Shared Zod schemas before processing, Requirement 14.1):

- `message:submit` `{ messageId, streamId, content, clientTimestamp }` → ack `{ status: 'sent', sequence }` or `{ status: 'failed', error }`. Idempotent with ownership check: if `messageId` is already persisted, the Backend verifies that the authenticated sender matches the original sender **and** that the payload matches the persisted record; only then does it return the original ack without rebroadcast. A known `messageId` from a different sender, or a payload that conflicts with the persisted message, is rejected with `ID_CONFLICT` (Requirements 8.8, 14.5).
- `sos:submit` `{ messageId, severity, content, manualOverride, clientTimestamp }` — validated against the explicit `SosSubmissionSchema`: `severity` must be one of `info | warning | critical | life-threatening`; `content` 1-2000 chars; event payload ≤ 4 KB. Invalid severity is rejected with a descriptive error (Requirements 6.8, 14.3). Processed through the same atomic transaction on the `sos:global` stream.
- `sync:request` `{ cursors: { [streamId]: cursor } }` → response `{ watermark, messages: [...] }` returning exactly the messages with sequence numbers greater than each cursor, **restricted to streams the requesting device is authorized to access** (channel membership, DM participation, `sos:global`), and bounded by the server's per-stream sequence watermark captured when the request began (Requirements 8.3, 5.1-5.2).
- `ack:received` `{ messageId, streamId, cursor }` → recorded idempotently in `delivery_records`; repeated transmissions are explicitly permitted and persist exactly once (Requirement 8.7).
- `sos:acknowledge` `{ messageId }` → human acknowledgement of an alert (Requirement 6.7); distinct from `ack:received`.
- `channel:join` / `channel:leave` `{ channelId }`.

Server → Client:

- `message:new` (full message with sequence and `stream_id`), `message:status` `{ messageId, status }`, `channel:created`, `sos:new`, `sos:missed` (sync catch-up), `device:connected` / `device:disconnected` (topology updates, emitted on first-connect / last-disconnect per device, Requirement 9.2), `ratelimit:rejected` `{ reason }` (Requirement 14.9).

### Authorization

Every protected REST route and socket event requires a valid token. DM history and DM sync streams are filtered by sender-or-target participation (Requirements 5.1-5.2). Channel messages and channel sync streams require membership (Requirement 4.5). Username changes verify the acting device's token (Requirement 5.4). Synchronization is authorization-scoped: a sync response never contains a message from a stream the requesting device may not access, so gap recovery cannot leak unauthorized content. Authorization is a pure predicate in Shared (`canAccessStream(device, streamId, memberships)`) so it is property-testable (Requirement 14, Authorization property).

### Presence Tracking

The Backend maintains an in-memory map `deviceId → Set<socketId>`, rebuilt on restart from `devices.last_seen_at`. `device:connected` is emitted when the set transitions from empty to non-empty; `device:disconnected` only when the **last** active socket for that device closes (Requirement 2.11, multi-tab). Per-tab rendering and single-ack-per-device behavior is handled client-side via IndexedDB as the shared tab state.

### Rate Limiting

In-memory sliding-window limiter keyed by deviceId (messaging 60/min, SOS 10/min) and by origin (registration 10/min), implemented as a pure function `applyRateLimit(state, event, now, limits) -> { allowed, newState }` in Shared for property testing (Requirement 14, Rate-limiting determinism). Rejections are explicit, user-visible errors, never silent drops (Requirement 14.8-14.9).

## Message Reliability

### Message Status State Machine

```mermaid
stateDiagram-v2
    [*] --> queued: composed, persisted to outbox (always)
    queued --> sent: atomic tx commits, durable ack received, removed from outbox
    sent --> delivered: recipient Recipient Acknowledgement durably recorded
    queued --> failed: permanent rejection
    sent --> failed: validation rejection
    [*] --> simulated: generated in Survival Simulator
```

`simulated` is a terminal state on a separate path: simulated messages never enter the real transport (Requirement 10.5).

### Universal Persistent Outbox

The outbox is an IndexedDB store keyed by a monotonically increasing local `queue_order` assigned at composition time. **All** outgoing messages enter the outbox before any transmission attempt, regardless of connectivity. Flush: on connection (or immediately, if already connected), after Authenticated Reconnection and SOS subscription, submit queued messages in `queue_order` order, awaiting each durable persistence acknowledgement before submitting the next; only then is the entry deleted from the outbox (Requirements 3.5, 8.10). Status transitions `queued → sent` on ack, `→ failed` on permanent rejection (Requirement 7.6). If the ack is lost but the transaction committed, the resubmission hits the idempotency check and returns the original acknowledgement — safe by design.

### Idempotent Submission with Ownership

`messages.message_id` is the primary key. On `message:submit` / `sos:submit`, the Backend first checks existence:

- **Not present** → atomic transaction (assign sequence, insert message, create delivery records) → ack with sequence.
- **Present, same authenticated sender, same payload** → return the original acknowledgement (with the original sequence number); no rebroadcast, no new transaction (Requirements 8.8, 14.5).
- **Present, different sender or conflicting payload** → reject with `ID_CONFLICT`; this covers unauthorized identifier reuse and partial-retry payload mutation.

This makes the at-least-once outbox flush safe: resubmission after a lost ack is harmless, and identifier hijacking is impossible.

### Durable, Retried Recipient Acknowledgements

On `message:new` or sync delivery, the Frontend persists the message in IndexedDB, advances its cursor, writes a `pending_acks` entry, and then sends `ack:received`; the entry is deleted only after the server confirms. On reconnection, all pending acknowledgements are retried before/alongside synchronization. The Backend updates `delivery_records.acknowledged_at` inside a transaction; the composite PK makes the update idempotent, so repeats persist exactly once per device per message (Requirement 8, Acknowledgement durability). `delivered` is reported to the sender only after the durable record exists (Requirement 8.7). Channel messages display per-recipient delivery counts (delivered/total) rather than a single delivered state (Requirement 3.8).

### Synchronization, Cursors, Watermarks, and Live Merge

- **Contiguous cursors**: a cursor for a stream is the highest sequence number `n` such that every sequence `1..n` is durably present in IndexedDB. `advanceCursor(current, receivedSequences)` returns that `n`; cursors never decrease (Requirement 8.6).
- **History baseline for new joins**: when a device joins a channel it has no cursor for, the server returns the channel's recent history from SQLite (a bounded recent window, Requirement 4.2) plus the current server watermark; the device sets its cursor to the highest contiguously received sequence of that baseline, or to `0` (full sync from sequence 1) when no baseline window is available, then synchronizes forward from there. The device never assumes local completeness for a stream it has not tracked.
- **Authorized scope and watermark**: `sync:request` is answered only for streams the requester can access (channel membership, DM participation, `sos:global`). The server captures each stream's current `last_sequence` as a **watermark** when the sync begins and returns messages with `cursor < sequence ≤ watermark`. Messages arriving after the watermark are delivered as live events, so they are neither skipped nor duplicated.
- **Live merge during sync**: while a sync response is in flight, incoming `message:new` events are held in a per-stream receive buffer keyed by sequence number and merged by the same dedup/sequence logic (`mergeSyncBatch`), so no earlier message is skipped by a later live arrival. The merge is idempotent: `merge(merge(history, batch), batch) == merge(history, batch)` (Requirement 8, Synchronization idempotence).
- **Gap recovery without unauthorized exposure**: gaps are recovered by re-requesting `cursor+1 .. watermark` per authorized stream; the authorization predicate guarantees a device only ever receives messages from its own channels, its own DM streams, and `sos:global` (Requirements 5.1-5.2, 8.3).
- Duplicates by Message Identifier are discarded on arrival but still acknowledged (Requirement 8.5).
- **Best-effort broadcast, reliable history**: real-time `message:new` emission is best-effort and may be missed or duplicated on the wire; recovery is always through persistent SQLite history plus cursor synchronization. Exactly-once is claimed only for **rendering per device** (at-least-once delivery + at-most-once dedup), never for network transmission.

### Automatic vs Human Acknowledgement

Two distinct acknowledgement channels, never conflated:

- **Delivery acknowledgement** (`ack:received`): automatic, per device per message, persisted locally in `pending_acks`, retried on reconnect, feeds Delivery Records and the `delivered` status (Requirement 3.7).
- **Human SOS acknowledgement** (`sos:acknowledge`): user action, recorded locally and on the backend, drives the unacknowledged count and the SOS Centre badge for `critical`/`life-threatening` alerts (Requirements 6.6-6.7).

## Network Visualization and Simulator

### Real Topology

The Network Map renders one React Flow node per connected device with username, short Device Identifier, and a status colour (Requirement 9.1). `device:connected`/`device:disconnected` events (emitted on first-connect / last-disconnect per device) update the graph within 1 second (Requirement 9.2). The page shows the LAN address of the Backend (Requirement 9.4). Real devices and Simulated Nodes use distinct styling plus a legend stating Simulated Nodes are not physical devices (Requirement 9.3, 19.4).

### Survival Simulator

The simulator runs entirely client-side on a separate in-memory graph. Adding a Simulated Node adds to this graph only (Requirement 10.1). Disconnecting a node recomputes routes among the remaining connected nodes (Requirement 10.2). Route computation uses breadth-first search for shortest paths, exposed as the pure function `computeRoute(graph, source, target) -> node[] | null` in Shared (Requirement 10.3).

Node failure handling: if source and target remain connected, BFS finds a route; otherwise the message is marked `simulated`/undeliverable (Requirement 10.4). Multi-hop delivery animates each consecutive hop along the route (Requirement 10.3). All simulated activity carries Message Status `simulated` and is never presented as a physical mesh network (Requirement 10.5). The simulator's graph is completely disjoint from the real topology: no simulated message ever enters the Socket.IO transport, and no real message enters the simulation graph.

## UI/UX Architecture

### Pages and Navigation

Seven pages with persistent sidebar navigation above 768 px and a collapsible mobile menu at or below 768 px (Requirement 13):

- **Overview** — live statistics (connected devices, channels, session messages, SOS count), connectivity indicators, Experimental Prototype Label (Requirement 1).
- **Messages** — channel and DM conversations with per-recipient delivery state (Requirement 3.8).
- **SOS Centre** — alert list ordered by sequence, unacknowledged badge, review list for `unknown` classifications (Requirements 6, 11.7).
- **Network Map** — React Flow topology with legend and LAN address (Requirement 9).
- **Emergency Intelligence** — Emergency Report submission with advisory severity suggestion and Manual Override (Requirement 11.5-11.6).
- **Survival Simulator** — simulated graph, node add/remove, simulated messaging (Requirement 10).
- **Settings** — username, backend address, identity reset, version, prototype label (Requirement 12).

### Colour Palette

Dark command-centre theme (Requirement 13.4): background `#0B0F14`, surface `#151C26`, primary accent `#FF7849`, emergency `#EF4444`, connected `#22C55E`. Severity colours map from the same palette family. All user content renders as plain text (Safe Rendering, Requirement 14.4).

### States and Reusable Components

Every list and page defines loading, empty, error, and disconnected states; the disconnected state always keeps the UI usable for composing outbox messages (Requirements 7.7, 15.5). Reusable components: `ConnectivityBanner` (separate server/internet indicators, internet shown as informational/unknown), `MessageList` + `MessageBubble` (with status chips), `SosAlertCard`, `TopologyGraph`, `SimulatedGraph`, `StateChip` (status/severity), `PrototypeLabel`, `EmptyState`, `ErrorState`, `Modal`, `NavSidebar`/`MobileNav`.

## Security Architecture

- **Tokens**: 32 bytes from `crypto.randomBytes`, returned once at registration, stored client-side in IndexedDB; the Backend stores only the SHA-256 hash (Requirements 2.3, 14.10). Token never appears in logs or API responses.
- **Authorization**: server-side on every protected resource; DM history and DM sync streams filtered by participation; channel messaging and sync gated on membership (Requirement 5). Idempotent submission verifies sender ownership of existing Message Identifiers and rejects conflicts (Requirements 8.8, 14.5).
- **Validation**: Zod schemas in Shared validate every payload, including the explicit SOS submission schema with its severity enum; 4 KB event / 2000 char content limits (Requirements 14.1-14.3).
- **Safe Rendering**: React text interpolation only; no `dangerouslySetInnerHTML` anywhere. Tests assert that user-generated text containing angle brackets, script tags, or event-handler syntax renders as literal text and cannot execute as HTML or JavaScript — while legitimate angle brackets in message text (e.g. "use <n> for the count") remain visible as typed (Requirement 14.4).
- **Rate limiting**: sliding windows per device and per origin with explicit visible rejections (Requirements 14.6-14.9).
- **No end-to-end encryption**: this MVP deliberately does not implement end-to-end encryption. **Hosted Demonstration Mode requires HTTPS** (reverse proxy terminating TLS); in Local LAN Mode tokens travel unencrypted over the LAN — this is the documented Trusted-LAN Model, stated in README and architecture docs with its limitations (Requirements 14.11, 19.5, 20.6).
- **Plain-HTTP LAN compatibility**: message and device identifiers are generated via a UUID v4 helper that falls back to non-secure-context randomness, so no core feature depends on secure-context-only browser APIs (Requirement 16.6 documents the Service Worker caveat separately).
- **Secrets**: all configuration in environment variables or git-ignored local files; no secrets in the repository (Requirement 14.10).
- **No external requests**: core functionality never makes external network requests; internet availability is displayed as informational and "unknown/unverified" unless independently established (Requirement 15).

## Offline-First Architecture

- **Connectivity model**: Local Server Connectivity is an active probe (`/api/health` + socket state), reported independently of Internet Availability. Internet Availability is displayed as **informational only**, and defaults to "unknown / unverified": `navigator.onLine` is a browser hint that is neither proof of internet access nor of its absence, and DEADNET never performs external requests to verify it. Neither indicator is ever used to gate core functionality (Requirements 1.5, 15).
- **Local server discovery**: documentation instructs users to open the LAN address shown on the Network Map page; no auto-discovery protocol is built (scope control).
- **Persistence**: all message history, cursors, universal outbox, and pending acknowledgements in IndexedDB (Requirement 7).
- **Reconnection**: Socket.IO auto-reconnect with exponential backoff; on restore, Authenticated Reconnection, retry of pending acknowledgements, then Synchronization by cursors (Requirements 8.1-8.2).
- **Offline composition**: messages composed while offline go to the outbox (as all messages do) and remain editable/readable with cached history (Requirements 3.4, 7.7, 15.5).
- **Service Worker (P1)**: optional asset caching with the fully-fetched-before-activate rule (Requirement 16.5); the core features work when the service worker is absent or fails (Requirement 15.4), including on plain-HTTP LAN IPs where browsers may refuse service workers (Requirement 16.6).

## Testing Strategy

**Unit tests (Vitest)**: schema validation (including SOS submission severity rejection cases), classifier, rate limiter, cursor advance (contiguity, new-join baselines), route computation, error envelopes, idempotent-submission ownership/conflict paths, specific example flows.

**Integration tests**: two simulated devices against an in-memory/ephemeral SQLite backend (registration, channel messaging, DM authorization, SOS delivery within the LAN test conditions of Requirements 3.1, 6.4); outbox flush ordering and removal-only-after-durable-ack; pending-ack retry on reconnect; multi-tab presence (device marked disconnected only after last socket); backend restart restoring state from SQLite (Requirement 7.4); reconnection synchronization with gap recovery, watermark bounding, and live-message merging during sync; atomic transaction rollback under injected failure. All tests run without network access (Requirement 17.2).

**Safe-rendering tests**: property tests generate message content containing angle brackets, `<script>` fragments, and attribute-like syntax; assertions verify (a) the rendered DOM contains the text literally, (b) no script element or inline handler is created, and (c) legitimate angle brackets survive rendering as text (Requirement 14.4).

**Responsive UI tests**: component-level tests of the nav breakpoint at 768 px using Vitest + Testing Library; visual spot checks of palette values.

**Property-based tests (fast-check, min 100 iterations each)**: one test per Correctness Property below, each tagged with `Feature: deadnet, Property {n}`. PBT is appropriate here because the Shared package exposes pure functions with large input spaces (messages, graphs, event sequences) — exactly the PBT-suitable case; the I/O and UI layers are covered by the unit/integration tests above instead.

**Kiro workflows early**: the `.kiro` directory with steering documents (product, stack, structure) is created and committed at project start, together with at least one useful testing hook (a `PostFileSave`/`PostToolUse` hook that runs the affected package's Vitest suite on source-file saves). These are tracked by Git from the first commit, not postponed to the end (Requirements 20.4-20.5, 21.1).

**CI**: non-zero exit on failure (Requirement 17.4).

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

The prework analysis mapped every requirement with an associated Correctness Properties block (Requirements 8, 10, 11, 14, 18). After reflection, overlapping draft properties were consolidated: deduplication at client and broker merge into one dedup property; the four routing properties reduce to validity plus resilience; SOS ordering and no-loss combine into the exactly-once rendering property. Non-property acceptance criteria (UI aesthetics, latency targets, documentation) are covered by the unit/integration strategy instead.

### Property 1: Deduplication

*For any* multiset of messages (with duplicates) submitted to the deduplication logic, the output contains each Message Identifier exactly once, and the retained instance is one of the input instances; at the broker, each unique Message Identifier is broadcast at most once regardless of submission count, and only when first persisted.

**Validates: Requirements 8.4, 8.5, 8.8, 14.5, 18.5**

### Property 2: Synchronization merge idempotence

*For any* local history, sync batch, and set of live messages buffered during the sync, `merge(merge(history, batch), batch) == merge(history, batch)`; merging a live message and its sync-batch duplicate yields exactly one rendered instance.

**Validates: Requirements 8.4, 8.5**

### Property 3: No loss by sequence within the watermark

*For any* synchronization scoped to a stream the device is authorized to access, the local history afterwards contains every message of that stream whose sequence number is at or below the server watermark captured at sync start; live messages above the watermark are delivered by the buffer-merge path.

**Validates: Requirements 8.3, 18.4**

### Property 4: Cursor monotonicity and contiguity

*For any* sequence of received messages in a stream, the Synchronization Cursor never decreases and always equals the largest `n` such that all sequence numbers `1..n` are durably received; for a newly joined channel, the cursor is the contiguous maximum of the history baseline received for that join.

**Validates: Requirements 4.2, 8.6**

### Property 5: Outbox order preservation and durable removal

*For any* sequence of queued messages, flushing the outbox delivers them in original composition order, each awaits its durable persistence acknowledgement before the next is submitted, and an entry is removed from the outbox if and only if the server has durably acknowledged it.

**Validates: Requirements 3.5, 7.6, 8.10**

### Property 6: Idempotent submission with ownership

*For any* persisted message, submitting it again any number of times with the same authenticated sender and identical payload returns the original acknowledgement with no additional broadcast: `submit(submit(m)) == submit(m)`; submitting a known Message Identifier with a different sender or conflicting payload is always rejected.

**Validates: Requirements 8.8, 14.5**

### Property 7: Acknowledgement durability and idempotent retry

*For any* sequence of Recipient Acknowledgements — including repeats, retries after reconnection, and interrupted sequences — the backend's Delivery Records contain each acknowledgement exactly once per device per message, and `delivered` is reported only after durable recording; every locally persisted message yields a pending acknowledgement that is eventually transmitted.

**Validates: Requirements 3.7, 8.7**

### Property 8: Routing validity (shortest path, no repetition)

*For any* connected simulated graph and source/target pair, the computed route starts at the source, ends at the target, contains no repeated nodes, and every consecutive pair is joined by an edge.

**Validates: Requirements 10.3, 10.4**

### Property 9: Disconnection resilience

*For any* graph and node removal, if source and target remain connected a route is found; if disconnected, no route is returned.

**Validates: Requirements 10.2, 10.4**

### Property 10: Route recomputation determinism

*For any* unchanged graph, recomputing routes yields identical results.

**Validates: Requirements 10.2, 10.4**

### Property 11: Classifier determinism and safe default

*For any* report text, classifying twice with the Deterministic Classifier yields identical results; unclassifiable inputs yield `unknown` with the requires-human-review flag; classifiable outputs are always one of the four Severity Levels.

**Validates: Requirements 11.1, 11.2, 11.7**

### Property 12: Manual override precedence

*For any* advisory classification and user-selected Severity Level, the recorded severity equals the user's selection and is never downgraded.

**Validates: Requirements 6.2, 11.6**

### Property 13: SOS independence from classification

*For any* SOS Broadcast submitted while classification is disabled, failing, or timing out, the broadcast is still persisted and distributed.

**Validates: Requirements 11.3, 11.8, 11.9**

### Property 14: Validation and safe rendering

*For any* generated valid message, schema validation accepts it; for any mutation that breaks validity, validation rejects it. *For any* generated content — including text containing angle brackets, `<script>` fragments, and event-handler syntax — the rendered output displays that content as literal text, creates no executable HTML or JavaScript, and preserves legitimate angle brackets; rendered content never exceeds the configured maximum length.

**Validates: Requirements 14.2, 14.3, 14.4**

### Property 15: Authorization filtering

*For any* device requesting Direct Message history or a synchronization batch, only conversations and streams in which that device is sender, target, or authorized member are returned; no message from an unauthorized stream ever appears in a response.

**Validates: Requirements 5.1, 5.2, 8.3**

### Property 16: Rate limiting determinism and visible SOS rejection

*For any* event sequence and fixed limits, the accept/reject partition depends only on timestamps and Device Identifiers; every rejected SOS event yields an explicit error.

**Validates: Requirements 14.6, 14.7, 14.8, 14.9**

### Property 17: SOS ordering and exactly-once rendering

*For any* set of SOS Broadcasts, ordering by Sequence Number on the `sos:global` stream is a total order matching render order regardless of client timestamps; for any delivery sequence interrupted by disconnections, at-least-once synchronization plus at-most-once deduplication yields exactly-once rendering per device while storage is intact (no exactly-once network transmission is claimed); every valid SOS has one of the four severities and a parseable display timestamp.

**Validates: Requirements 18.1, 18.2, 18.5, 18.6**

### Property 18: Atomic sequence integrity

*For any* set of concurrent message submissions, every committed message has a unique `(stream_id, sequence_number)` pair, each stream's committed sequence numbers form a gap-free prefix `1..last_sequence`, and no message is acknowledged `sent` unless its message, sequence, and delivery records all committed.

**Validates: Requirements 3.1, 3.3, 8.1**

## Error Handling

- **Uniform error envelope** on REST (`{ error: { code, message } }`) and socket acks (`{ status: 'failed', error }`), with descriptive, user-visible messages (Requirements 3.9, 14.3).
- **Auth failures**: `AUTH_INVALID` connect errors; after three consecutive rejections the Frontend offers identity reset (Requirement 2.13).
- **Idempotency conflicts**: `ID_CONFLICT` when a known Message Identifier is submitted by a different sender or with a conflicting payload (Requirements 8.8, 14.5).
- **Validation failures**: rejected before broadcast, never stored; invalid SOS severity rejected by the SOS submission schema with a descriptive error (Requirements 6.8, 14.3).
- **Rate-limit rejections**: surfaced in the UI with reason (Requirement 14.9); SOS rejections are explicit, never silent (Requirement 14.8).
- **Offline backend**: UI stays usable, outbox accepts messages, cached history readable (Requirement 15.5).
- **Backend restart**: full state restored from SQLite, including `stream_state` per `stream_id` (Requirement 7.4); clients re-synchronize via cursors and retry pending acknowledgements.
- **Storage cleared**: device treated as new, full re-synchronization (Requirement 18.6).
- **Classifier failure**: `unknown` + human review, SOS path unaffected (Requirements 11.7, 11.9).
- **Cleartext / prototype framing**: no end-to-end encryption (documented Trusted-LAN Model), HTTPS mandatory in Hosted Demonstration Mode, prototype label and no-guarantee language present throughout (Requirements 1.4, 18.7, 19.4, 20.6).

## Deployment

- **Single-process server**: the production deployment is one Express server process serving the built frontend, the REST API, and the Socket.IO endpoints from a single origin (Requirement 15.1-15.2).
- **Build**: `npm ci && npm run build` (npm workspaces) produces the frontend bundle, embedded in / served by Express as static assets; a single root `package-lock.json` governs all workspaces.
- **Configuration**: environment variables `HOST`, `PORT`, `DB_PATH` (path to the SQLite file, on persistent storage configurable per deployment), and `DEPLOYMENT_MODE` (`lan` | `hosted`), plus optional `OLLAMA_URL`; no secrets in the repo (Requirement 14.10).
- **Local LAN Mode**: run the server (`npm start`) on a LAN machine; devices browse to the LAN address over plain HTTP; no internet needed post-installation; core identifiers and messaging work without secure-context APIs (Requirement 19.1).
- **Hosted Demonstration Mode**: same single server behind mandatory HTTPS (Caddy or similar reverse proxy terminating TLS) with `DEPLOYMENT_MODE=hosted`; Frontend displays the internet-present notice; Service Worker and PWA are available in this mode (Requirements 19.2, 19.3, 19.5).
- **Persistent storage**: SQLite file location via `DB_PATH` on a mounted volume; survives restarts (Requirement 7.4).
- **Kiro assets early**: `.kiro` steering documents and the test-run hook are created and Git-tracked at project start (Requirements 20.4-20.5, 21.1-21.2).
- **Judge setup**: README documents a three-command setup and the demo script, feature overview, and setup instructions are mandatory deliverables in the repo (Requirement 19.6).

## Project Directory Structure

```
deadnet/
├── .kiro/
│   ├── specs/deadnet/          # this spec (requirements, design, tasks)
│   ├── hooks/                  # test-run + quality hooks (created early, Git-tracked)
│   └── steering/               # product, stack, structure steering docs (Req 20.5)
├── packages/
│   ├── frontend/               # React/Vite/Tailwind SPA
│   │   └── src/
│   │       ├── pages/          # Overview, Messages, Sos, NetworkMap, Intel, Simulator, Settings
│   │       ├── components/     # reusable components
│   │       └── lib/            # idb stores, socket client, outbox, sync, uuid fallback
│   ├── backend/                # Express + Socket.IO (single server process)
│   │   └── src/
│   │       ├── routes/         # REST
│   │       ├── socket/         # gateway, auth, presence, handlers
│   │       ├── db/             # sqlite schema, atomic transactions, queries
│   │       └── limiter/        # rate limiting state
│   └── shared/                # types, zod schemas, pure logic
│       └── src/
│           ├── dedup.ts, sync.ts, routing.ts, cursor.ts, acks.ts,
│           ├── classifier.ts, ratelimit.ts, streamId.ts, uuid.ts, schemas/sos.ts
├── tests/                      # cross-package integration tests
├── docs/                       # architecture, deployment, Kiro usage (Req 20)
├── public/                     # web app manifest + icons (Req 16.2)
├── LICENSE                     # MIT (Req 20.1)
├── README.md                   # install/run/test (Req 20.2)
├── package.json / package-lock.json   # npm workspaces, single root lockfile
└── .nvmrc / engines            # Node.js 22
```

## Implementation Constraints

- **P0 first**: registration/auth, messaging, SOS, persistence, synchronization, responsive UI, topology, simulator, docs, core tests, deployment, and submission materials are implemented before anything else. The `.kiro` steering documents and the test-run hook are created and committed **at the start**, not deferred (Requirement 20.5, 21).
- **P1 after stability**: emergency classification UI depth, PWA/service worker, expanded hooks, expanded tests land only after the P0 core is stable.
- **P2 optional**: WebRTC transport and Ollama integration remain behind capability flags; the MVP meets all P0 requirements without them (Requirement 22.3).
- **Complexity budget**: no message queue, no Redis, no ORM, no Docker requirement, no auto-discovery protocol, one server process, one root lockfile. A solo deliverable on the Dec 4, 2026 deadline.
- **Honest framing**: the application never claims physical mesh networking, end-to-end encryption, exactly-once network transmission, or guaranteed emergency delivery; simulated behavior is labeled everywhere, and the 500 ms targets are documented as measurable performance goals, not guarantees (Requirements 18.7, 19.4).

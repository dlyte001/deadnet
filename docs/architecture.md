# Architecture, persistence and communication contracts

This document describes the implemented application. Detailed design rationale and requirements remain in [design.md](../.kiro/specs/deadnet/design.md) and [requirements.md](../.kiro/specs/deadnet/requirements.md); these are preserved rather than replaced. When a historical draft differs, the source contracts referenced below describe current behavior.

## Components and trust boundary

`packages/shared` contains pure stream parsing, authorization, validation, sequencing/cursor operations, deduplication, rate-window logic and BFS. `packages/backend` hosts REST, Socket.IO, authentication, presence and SQLite. `packages/frontend` supplies React views, IndexedDB persistence, synchronization and local-only simulation. Production Express serves the Vite bundle from the same origin. The backend is essential; there is no client-to-client transport.

A TLS reverse proxy fronts hosted mode. Only configured proxy IPs/CIDRs influence client IP and HTTPS interpretation. Same-origin browser access is the default; additional origins must be explicitly configured on the serving application and target backend. Origin validation complements authentication and is not a replacement for it.

## SQLite

The authoritative schema is [schema.sql](../packages/backend/src/db/schema.sql). `devices` stores generated IDs, names and SHA-256 token hashes; `channels`/`memberships` store participation and join watermarks. `stream_state` owns next sequence numbers. `messages` stores durable content/timestamps; `delivery_records` snapshots intended device recipients. `sos_broadcasts` stores SOS metadata; `sos_acknowledgements` stores explicit human action separately.

The database uses WAL, foreign keys and atomic transactions. A send transaction allocates a sequence, writes the message and recipient records, and adds SOS metadata where applicable. The backend acknowledges `sent` and broadcasts only after commit. An exception rolls back the transaction. SQLite `synchronous=NORMAL` supports process restart recovery; abrupt host power loss may lose recent commits. This is not a power-loss durability guarantee. LAN file storage is durable across process restarts. Render Free hosted demonstrations use explicitly ephemeral files: instance restart, redeploy or sleep can remove all server state. `STORAGE_MODE` is reported by health/stats and drives the hosted reset notice; it cannot change filesystem durability.

Message count and database page limits bound demo growth; identities/channels/connections have independent caps. Limits reject new work visibly rather than silently delete history. WAL/checkpoint overhead still requires volume headroom. Use SQLite's backup API for a live backup; never copy just a live main database while omitting its WAL. Stop the service before a cold file backup. See [deployment](deployment.md).

## Authentication and presence

Registration issues a cryptographically random 32-byte hex token once. Only its SHA-256 hash is stored server-side. HTTP uses `Authorization: Bearer TOKEN`; Socket.IO handshake uses `auth: { token }`. A device ID hint is never authority. The browser stores its token only in origin-scoped IndexedDB. Tokens do not expire automatically; callsigns are not verified identities. Hosted registration is invite-only or closed. On an invalid hosted socket identity, `connect_error` retains `AUTH_INVALID` and adds `data.hostedIdentityRejected: true`. The frontend stops authenticated retries, persists that state across reload and offers explicit scoped reset/re-registration; cached drafts can be copied from Settings first. Reset clears old cursors/outbox to avoid replay into a fresh server history. Invitation admission remains mandatory. The access code admits a device, not a permanent shared authentication credential; it is not stored in the browser's persistent configuration.

All open tabs of one origin share an IndexedDB identity. Presence counts a device once until its last authenticated socket disconnects. REST membership changes update every live tab's channel rooms. Network Map shows authenticated client ↔ server sessions; it does not discover physical radio links.

## REST API

Source: [routes.ts](../packages/backend/src/http/routes.ts). JSON success bodies below list principal fields. Errors are `{ error: { code, message, details? } }`. Validation failures are 400/413, authentication 401, authorization/origin 403, missing records 404, conflicts 409, rate limits 429 and resource caps 503; unexpected errors use a generic 500 response. Health is public; registration is admission-controlled; other endpoints require bearer authentication.

| Method/path | Body/query | Result |
| --- | --- | --- |
| GET `/api/health` | None | `status`, `database`, `deploymentMode`, `registrationMode`, uptime; SQL readiness probe, no secrets. |
| POST `/api/register` | `username`, optional `registrationCode` required in invite mode | 201: `deviceId`, `username`, raw `token` once. |
| POST `/api/username` | `username` | `ok`, `username`. |
| GET `/api/channels` | None | `channels`: IDs, names, descriptions, member counts, joined state. |
| POST `/api/channels` | `name`, optional `description` | 201: `channelId`, `name`; creator joins. |
| POST `/api/channels/:id/join` or `/leave` | No acting device supplied | `ok`; authenticated device changes membership. |
| GET `/api/channels/:id/history` | `after`, `limit` (max 200) | Authorized `streamId`, watermark, `hasMore`, messages. |
| GET `/api/dms/:otherDeviceId/history` | `after`, `limit` | Pair is derived from caller + other device; cannot target a third party's pair. |
| GET `/api/devices` | None | Devices/names/connected state; no token hashes. |
| GET `/api/sos` | None | Up to 50 recent broadcasts. Full gap recovery uses global-stream sync. |
| GET `/api/stats` | None | Durable counts, authenticated presence, deployment mode, server address and uptime. |

## Socket.IO contracts

Source: [setup.ts](../packages/backend/src/socket/setup.ts), browser types in [socket.ts](../packages/frontend/src/lib/socket.ts), validation in [shared schemas](../packages/shared/src/schemas/index.ts).

| Event | Direction and contract |
| --- | --- |
| `hello` | Server → client after authentication: own identity, memberships, known DM streams, SOS watermark. |
| `message:submit` | Client → server, acknowledgement callback: `id`, `streamId`, `kind` channel/dm, `content`, `severity`, `clientTimestamp`. |
| `sos:submit` | Client → server: `id`, `content`, one of four severities, `manualSeverity`, optional `suggestedSeverity`, `manualOverride`, timestamp. Classification does not run. |
| Submit callback | `status: sent`, original sequence/server timestamp and recipient totals; matching replay adds `duplicate: true`. Conflicting ID reuse returns an error; no rebroadcast. |
| `message:new` / `sos:new` | Server → authorized recipients after commit. SOS uses `sos:global`. |
| `ack:received` | Client → server after local persistence: `messageId`, `streamId`, `kind: device`; callback `ok`. Duplicate receipts are idempotent. |
| `message:status` | Server → sender: message/stream ID and delivered/recipient counts. This is device delivery, not human acknowledgement. |
| `sos:acknowledge` | Client → server: `broadcastId`; callback `ok`, ID, server acknowledgement time. |
| `sos:acknowledged` | Server → authenticated clients: broadcast ID, acting device and cumulative human count. |
| `sync:request` | Client → server: up to 64 `{ streamId, cursor }` records. Callback contains authorized stream batches/watermarks, `discover` streams and sender-only `statuses` receipt repair. Unauthorized streams contain no messages/status snapshot. |
| `device:connected` / `device:disconnected` | Server → authenticated clients on first/last connection, not every tab. |
| `channel:created` | Server → authenticated clients; channel ID/name. |
| `ratelimit:rejected` | Visible rejection notification. Submit callbacks retain error envelopes; control-event flood rejection may cause callback timeout/retry. |

Stream IDs: `channel:CHANNEL_ID`, `dm:SMALLER_DEVICE_ID:LARGER_DEVICE_ID`, `sos:global`. Sequences are independent for each stream. Backend timestamps are authoritative display times; local composition timestamps are retained.

## Browser message lifecycle and sync

1. Validate and commit every outgoing item to the origin-scoped IndexedDB `outbox`, allocating transactional monotonic composition order.
2. If connected, flush the queue in order using the original identifier. Remove only after durable server acknowledgement; temporary failures keep the head queued, permanent errors remain visibly failed for review/retry.
3. Persist received history and intended-recipient pending device receipts before advancing the contiguous stream cursor. A gap stops advancement even if later sequences arrived.
4. On reconnect, retry pending receipts, synchronize bounded history to captured watermarks, merge live arrivals and deduplicate by stream/sequence/identifier, then flush outgoing work. Periodic recovery also repairs transient failures.
5. Sender-only receipt snapshots repair delivery counts even at an already-current history cursor. Historical messages for which the device was not an intended recipient do not create forbidden pending receipts.
6. Human SOS action is stored as pending and marked confirmed only after server success. It is distinct from automatic device delivery and remains recoverable after reload.

IndexedDB stores identity, messages, outbox, cursors, pending receipts, SOS alerts/human actions, settings and queue metadata. Backend selection switches the namespace; reset clears the current origin's local records, not server data. There is no service worker/offline asset shell.

## Simulator

The six-node virtual graph uses shared BFS with stable adjacency ordering to find shortest hop routes. Disabled relays/removed edges are excluded. Three deterministic scenarios demonstrate a working route, alternative route and partition. Playback is local React state, supports reduced motion, and never calls the real send/SOS/outbox APIs. It is not a radio model, physical mesh or delivery guarantee.

## Verification

Vitest exercises shared properties, backend transactions/auth/streams, fake-IndexedDB recovery and React components. Separate Chrome runners exercise built Express output, native browser storage/transport, real process restart, responsive layouts and a local TLS proxy for hosted behavior. Historical evidence remains under `docs/evidence`; new security tests cover actual HTTP/socket origin and admission boundaries. Owner physical messaging evidence is separately scoped in [the note](evidence/phase7/owner-lan-verification.md). See the [preparation report](phase7-preparation.md) for final counts and limitations.

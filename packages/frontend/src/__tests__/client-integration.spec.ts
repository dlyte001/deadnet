/** Phase 4 browser persistence engines against the actual Phase 3 contracts. */
import "fake-indexeddb/auto";
import { afterEach, expect, it, vi } from "vitest";
import { startHarness, registerClient, emitAck, waitFor, type TestHarness, type TestClient } from "../../../backend/src/__tests__/helpers.js";
import { openDeadnetDb } from "../lib/db.js";
import { AckEngine, OutboxEngine } from "../lib/outbox.js";
import { SyncClient, persistMessages } from "../lib/sync.js";
import { uuidv4 } from "../lib/uuid.js";
import type { Message } from "@deadnet/shared";
import type { SosNewEvent } from "../lib/socket.js";
let harness: TestHarness;
let clients: TestClient[] = [];
afterEach(async () => { for (const c of clients) c.socket.disconnect(); clients = []; await harness?.cleanup(); });

it("two devices: offline queue, ordered durable flush, delivery receipts, duplicate retry and DM", async () => {
  harness = await startHarness();
  const a = await registerClient(harness, "Alpha"), b = await registerClient(harness, "Bravo"); clients.push(a, b);
  const dbA = await openDeadnetDb(`http://a-${uuidv4()}.local`), dbB = await openDeadnetDb(`http://b-${uuidv4()}.local`);
  const engine = new OutboxEngine(dbA, { onQueued: vi.fn(), onSent: vi.fn(), onFailed: vi.fn() });
  a.socket.disconnect();
  const first = await engine.compose({ streamId: "channel:general", kind: "channel", content: "First offline", severity: "info" });
  await engine.compose({ streamId: "channel:general", kind: "channel", content: "Second offline", severity: "info" });
  await engine.flush(a.socket, a.deviceId);
  expect(await dbA.count("outbox")).toBe(2);
  const arrived: Message[] = [];
  b.socket.on("message:new", (m: Message) => arrived.push(m));
  const hello = waitFor(a.socket, "hello"); a.socket.connect(); await hello;
  await engine.flush(a.socket, a.deviceId);
  await vi.waitFor(() => expect(arrived).toHaveLength(2));
  expect(arrived.map((m) => m.content)).toEqual(["First offline", "Second offline"]);
  expect(await dbA.count("outbox")).toBe(0);
  await persistMessages(dbB, arrived, b.deviceId);
  const status = waitFor<{ deliveredCount: number; recipientCount: number }>(a.socket, "message:status");
  await new AckEngine(dbB).flush(b.socket);
  expect(await status).toMatchObject({ deliveredCount: 1, recipientCount: 1 });
  expect(await dbB.count("pending_acks")).toBe(0);
  await engine.compose({ ...first, id: first.id });
  await engine.flush(a.socket, a.deviceId);
  expect(await dbA.count("messages")).toBe(2);
  expect(arrived).toHaveLength(2);
  const dm = [a.deviceId, b.deviceId].sort();
  const receipt = waitFor<Message>(b.socket, "message:new");
  await engine.compose({ streamId: `dm:${dm[0]}:${dm[1]}`, kind: "dm", content: "Private", severity: "info" });
  await engine.flush(a.socket, a.deviceId);
  expect((await receipt).content).toBe("Private");
});

it("offline SOS recovers through sync once, buffers live arrivals and restores pending acknowledgements", async () => {
  harness = await startHarness();
  const a = await registerClient(harness, "Alpha"), b = await registerClient(harness, "Bravo"); clients.push(a, b);
  const db = await openDeadnetDb(`http://sos-${uuidv4()}.local`);
  b.socket.disconnect();
  await emitAck(a.socket, "sos:submit", { id: uuidv4(), content: "Need rescue", severity: "life-threatening", manualSeverity: "life-threatening", manualOverride: true, clientTimestamp: new Date().toISOString() });
  const hello = waitFor(b.socket, "hello"); b.socket.connect(); await hello;
  const received: Message[] = [];
  const sync = new SyncClient(db, b.socket, b.deviceId, (messages) => { received.push(...messages); });
  await sync.synchronize(); await sync.synchronize();
  expect(await db.count("messages")).toBe(1);
  expect(received[0]).toMatchObject({ kind: "sos", severity: "life-threatening", content: "Need rescue", sequenceNumber: 1 });
  expect((await db.get("cursors", "sos:global"))?.cursor).toBe(1);
  expect(await db.count("pending_acks")).toBe(1);
  await new AckEngine(db).flush(b.socket);
  expect(await db.count("pending_acks")).toBe(0);
  const live = waitFor<SosNewEvent>(b.socket, "sos:new");
  await emitAck(a.socket, "sos:submit", { id: uuidv4(), content: "Second alert", severity: "critical", manualSeverity: null, clientTimestamp: new Date().toISOString() });
  const broadcast = await live;
  await persistMessages(db, [{ ...broadcast, streamId: "sos:global", kind: "sos", status: "sent" }], b.deviceId);
  await sync.synchronize();
  expect(await db.count("messages")).toBe(2);
});

it("backend selection supports bearer-authenticated cross-origin REST preflight", async () => {
  harness = await startHarness(":memory:", { allowedOrigins: ["http://another-lan-host:5173"] });
  const response = await fetch(`${harness.baseUrl}/api/username`, { method: "OPTIONS", headers: { Origin: "http://another-lan-host:5173", "Access-Control-Request-Headers": "authorization,content-type" } });
  expect(response.status).toBe(204);
  expect(response.headers.get("access-control-allow-origin")).toBe("http://another-lan-host:5173");
  const protectedResponse = await fetch(`${harness.baseUrl}/api/devices`);
  expect(protectedResponse.status).toBe(401);
});

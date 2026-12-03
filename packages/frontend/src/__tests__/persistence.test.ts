import "fake-indexeddb/auto";
import { describe, expect, it, vi } from "vitest";
import fc from "fast-check";
import type { Socket } from "socket.io-client";
import type { Message } from "@deadnet/shared";
import { clearInstanceData, openDeadnetDb } from "../lib/db.js";
import { OutboxEngine, AckEngine } from "../lib/outbox.js";
import { persistMessages, SyncClient } from "../lib/sync.js";
import { uuidv4 } from "../lib/uuid.js";

const callbacks = () => ({ onQueued: vi.fn(), onSent: vi.fn(), onFailed: vi.fn() });
const database = () => openDeadnetDb(`http://test-${uuidv4()}.local`);
const input = (content = "hello") => ({ streamId: "channel:general", kind: "channel" as const, severity: "info", content });
export function message(n: number, streamId = "channel:general"): Message {
  return { id: `message-${n}`, streamId, kind: streamId === "sos:global" ? "sos" : "channel", senderId: "sender01", senderUsername: "Sender", content: `message ${n}`, sequenceNumber: n, status: "sent", severity: "critical", clientTimestamp: new Date().toISOString(), serverTimestamp: new Date().toISOString() };
}
function socketWith(handler: (event: string, payload: Record<string, unknown>, ack: (data: unknown) => void) => void): Socket {
  return { connected: true, emit: handler } as unknown as Socket;
}

describe("IndexedDB and durable receive", () => {
  it("scopes identity, history and reset per backend origin", async () => {
    const a = `http://a-${uuidv4()}.local`, b = `http://b-${uuidv4()}.local`;
    const db = await openDeadnetDb(a), other = await openDeadnetDb(b);
    const identity = { deviceId: "device01", token: "secret", username: "One", registeredAt: "now", authFailures: 0 };
    await db.put("identity", identity, "device");
    await persistMessages(db, [message(1)], "device01");
    expect(await db.get("identity", "device")).toEqual(identity);
    expect(await other.getAll("messages")).toEqual([]);
    await other.put("identity", identity, "device");
    await clearInstanceData(a);
    expect(await db.getAll("messages")).toEqual([]);
    expect(await db.get("identity", "device")).toBeUndefined();
    expect(await other.get("identity", "device")).toEqual(identity);
  });
  it("commits history and pending receipts before cursor advances; fills gaps", async () => {
    const db = await database();
    await persistMessages(db, [message(1), message(3)], "device01");
    expect((await db.get("cursors", "channel:general"))?.cursor).toBe(1);
    expect(await db.count("pending_acks")).toBe(2);
    await persistMessages(db, [message(2), message(3)], "device01");
    expect((await db.get("cursors", "channel:general"))?.cursor).toBe(3);
    expect(await db.count("messages")).toBe(3);
    expect(await db.count("pending_acks")).toBe(3);
  });
  it("retains receipt after disconnect and retries until confirmed", async () => {
    const db = await database(), ack = new AckEngine(db);
    await persistMessages(db, [message(1)], "device01");
    await ack.flush({ connected: false } as Socket);
    expect(await db.count("pending_acks")).toBe(1);
    await ack.flush(socketWith((_event, _payload, done) => done({ ok: true })));
    expect(await db.count("pending_acks")).toBe(0);
  });
  it("generates UUIDs without secure-context crypto", () => {
    vi.stubGlobal("crypto", undefined);
    try { expect(uuidv4()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/); }
    finally { vi.unstubAllGlobals(); }
  });
});

describe("universal outbox", () => {
  it("Feature: deadnet, Property 5 — order and removal only after durable acknowledgement", async () => {
    await fc.assert(fc.asyncProperty(fc.array(fc.string({ minLength: 1, maxLength: 40 }), { minLength: 1, maxLength: 8 }), async (texts) => {
      const db = await database(), engine = new OutboxEngine(db, callbacks());
      const entries = [];
      for (const content of texts) entries.push(await engine.compose(input(content)));
      const seen: string[] = [];
      let release: (() => void) | undefined;
      const socket = socketWith((_event, payload, done) => { seen.push(String(payload.id)); release = () => done({ status: "sent", sequenceNumber: seen.length, serverTimestamp: new Date().toISOString() }); });
      const flush = engine.flush(socket, "device01");
      for (let n = 0; n < entries.length; n++) {
        await vi.waitFor(() => expect(seen.length).toBe(n + 1), { interval: 1 });
        expect(await db.get("outbox", entries[n]!.id)).toBeDefined();
        const next = release!; release = undefined; next();
      }
      await flush;
      expect(seen).toEqual(entries.map((e) => e.id));
      expect(await db.count("outbox")).toBe(0);
      expect(await db.count("messages")).toBe(texts.length);
    }), { numRuns: 100 });
  }, 60000);
  it("a lost persistence acknowledgement retains the entry and retries the same identifier", async () => {
    const db = await database(), engine = new OutboxEngine(db, callbacks());
    const entry = await engine.compose(input("lost acknowledgement"));
    await engine.flush(socketWith(() => {}), "device01");
    expect((await db.get("outbox", entry.id))?.state).toBe("queued");
    const seen: string[] = [];
    await engine.flush(socketWith((_event, payload, done) => { seen.push(String(payload.id)); done({ status: "sent", sequenceNumber: 1, serverTimestamp: new Date().toISOString(), duplicate: true }); }), "device01");
    expect(seen).toEqual([entry.id]);
    expect(await db.count("outbox")).toBe(0);
  }, 15000);
  it("allocates durable order across concurrent engines and reloads", async () => {
    const db = await database();
    const a = new OutboxEngine(db, callbacks()), b = new OutboxEngine(db, callbacks());
    const entries = await Promise.all([a.compose(input("a")), b.compose(input("b")), a.compose(input("c"))]);
    expect(entries.map((e) => e.queueOrder)).toEqual([1, 2, 3]);
    const c = new OutboxEngine(db, callbacks());
    expect((await c.compose(input("d"))).queueOrder).toBe(4);
  });
  it("temporary rejection retains head and stops later submissions; permanent failure is visible", async () => {
    const db = await database(), cb = callbacks(), engine = new OutboxEngine(db, cb);
    const first = await engine.compose(input("first")); await engine.compose(input("second"));
    const emit = vi.fn((_event, _payload, done) => done({ error: { code: "RATE_LIMITED", message: "Wait" } }));
    await engine.flush(socketWith(emit), "device01");
    expect(emit).toHaveBeenCalledTimes(1);
    expect((await db.get("outbox", first.id))?.state).toBe("queued");
    expect(cb.onFailed).toHaveBeenCalledWith(expect.anything(), "Wait");
    await engine.flush(socketWith((_event, _payload, done) => done({ error: { code: "FORBIDDEN", message: "Join first" } })), "device01");
    expect((await db.get("outbox", first.id))?.state).toBe("failed");
  });
});

it("sync discovers streams, drains interleaved live messages and bounds fixed watermarks", async () => {
  const db = await database(); let requests = 0;
  const received: Message[] = [];
  const socket = socketWith((_event, _payload, done) => {
    requests++;
    if (requests === 1) done({ streams: [{ streamId: "sos:global", authorized: true, watermark: 0, hasMore: false, messages: [] }], discover: [{ streamId: "channel:general", watermark: 2 }] });
    else {
      sync.bufferLive("channel:general", message(3));
      sync.bufferLive("channel:general", message(2));
      done({ streams: [{ streamId: "channel:general", authorized: true, watermark: 3, hasMore: false, messages: [message(1), message(2), message(3)] }], discover: [] });
    }
  });
  const sync = new SyncClient(db, socket, "device01", (batch) => { received.push(...batch); });
  await sync.synchronize();
  expect(await db.count("messages")).toBe(3);
  expect((await db.get("cursors", "channel:general"))?.cursor).toBe(3);
  expect(new Set(received.map((m) => m.id)).size).toBe(3);
  expect(sync.isSyncing()).toBe(false);
});

// Regressions: a partial receipt must not freeze a later complete receipt, and
// joined-after-send history is not an intended recipient delivery.
it("merges increasing delivery counts without queuing unauthorized historical acknowledgements", async () => {
  const db = await database();
  await persistMessages(db, [{ ...message(1), senderId: "device01", status: "delivered", deliveredCount: 1, recipientCount: 2 }], "device01");
  await persistMessages(db, [{ ...message(1), senderId: "device01", status: "delivered", deliveredCount: 2, recipientCount: 2 }], "device01");
  await persistMessages(db, [{ ...message(1), senderId: "device01", status: "sent", deliveredCount: 0, recipientCount: 2 }], "device01");
  expect(await db.get("messages", "message-1")).toMatchObject({ status: "delivered", deliveredCount: 2 });
  await persistMessages(db, [{ ...message(2), receiptRequired: false }], "device01");
  expect(await db.count("pending_acks")).toBe(0);
});
it("repairs receipt state with an already-current cursor", async () => {
  const db = await database();
  await persistMessages(db, [{ ...message(1), senderId: "device01", deliveredCount: 0, recipientCount: 2 }], "device01");
  const sync = new SyncClient(db, socketWith((_event, _payload, done) => done({
    streams: [{ streamId: "channel:general", authorized: true, watermark: 1, messages: [], statuses: [{ id: "message-1", streamId: "channel:general", status: "delivered", deliveredCount: 2, recipientCount: 2 }] }], discover: [],
  })), "device01", () => {});
  await sync.synchronize();
  expect(await db.get("messages", "message-1")).toMatchObject({ status: "delivered", deliveredCount: 2 });
  expect((await db.get("cursors", "channel:general"))?.cursor).toBe(1);
});

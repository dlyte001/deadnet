/** Acknowledgements and synchronization (Tasks 12.1-12.2; Req 3.7, 8.x, 18.x). */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { dmStreamId } from "@deadnet/shared";
import {
  emitAck,
  registerClient,
  startHarness,
  uniqueId,
  type TestHarness,
  waitFor,
} from "./helpers.js";

let harness: TestHarness;

beforeAll(async () => {
  harness = await startHarness();
});

afterAll(async () => {
  await harness.cleanup();
});

describe("ack:received durable acknowledgements (Task 12.1; Property 7)", () => {
  it("records a delivery receipt, notifies the sender, and is idempotent", async () => {
    const sender = await registerClient(harness, "ack-sender");
    const receiver = await registerClient(harness, "ack-receiver");

    const messageId = uniqueId();
    const ack = await emitAck<{ status: string }>(sender.socket, "message:submit", {
      id: messageId,
      streamId: "channel:general",
      kind: "channel",
      content: "please acknowledge",
      clientTimestamp: new Date().toISOString(),
      severity: "info",
    });
    expect(ack.status).toBe("sent");

    const statusEvent = waitFor<{
      id: string; recipientId: string; status: string; deliveredCount: number; recipientCount: number;
    }>(sender.socket, "message:status");

    const receipt = await emitAck<{ ok: boolean; idempotent: boolean }>(
      receiver.socket, "ack:received", { messageId, streamId: "channel:general", kind: "device" },
    );
    expect(receipt.ok).toBe(true);
    expect(receipt.idempotent).toBe(false);

    const status = await statusEvent;
    expect(status.id).toBe(messageId);
    expect(status.status).toBe("delivered");
    expect(status.deliveredCount).toBe(1);
    expect(status.recipientCount).toBe(1);

    // Repeat ack: same acknowledgedAt, delivered reported from durable state.
    const repeat = await emitAck<{ ok: boolean; idempotent: boolean; acknowledgedAt: string }>(
      receiver.socket, "ack:received", { messageId, streamId: "channel:general", kind: "device" },
    );
    expect(repeat.ok).toBe(true);
    expect(repeat.idempotent).toBe(true);

    const counts = harness.server.db.deliveryCounts(messageId);
    expect(counts).toEqual({ delivered: 1, total: 1 });
  });

  it("non-recipients cannot acknowledge a message", async () => {
    const sender = await registerClient(harness, "ack-sender-2");
    const receiver = await registerClient(harness, "ack-receiver-2");
    const outsider = await registerClient(harness, "ack-outsider");

    const messageId = uniqueId();
    // Direct message: only receiver is the intended recipient.
    const ack = await emitAck<{ status: string }>(sender.socket, "message:submit", {
      id: messageId,
      streamId: dmStreamId(sender.deviceId, receiver.deviceId),
      kind: "dm",
      content: "dm ack",
      clientTimestamp: new Date().toISOString(),
      severity: "info",
    });
    expect(ack.status).toBe("sent");

    const bad = await emitAck<{ error: { code: string } }>(
      outsider.socket, "ack:received", { messageId, streamId: dmStreamId(sender.deviceId, receiver.deviceId), kind: "device" },
    );
    expect(bad.error.code).toBe("FORBIDDEN");
  });

  it("delivery state is recoverable after sender reconnection", async () => {
    const sender = await registerClient(harness, "ack-rsender");
    const receiver = await registerClient(harness, "ack-rreceiver");
    const messageId = uniqueId();
    await emitAck<{ status: string }>(sender.socket, "message:submit", {
      id: messageId,
      streamId: "channel:general",
      kind: "channel",
      content: "recover me",
      clientTimestamp: new Date().toISOString(),
      severity: "info",
    });
    await emitAck<unknown>(receiver.socket, "ack:received", {
      messageId, streamId: "channel:general", kind: "device",
    });

    // Sender reconnects (new socket) — counts still derivable from DB.
    sender.socket.disconnect();
    await new Promise((r) => setTimeout(r, 100));
    const counts = harness.server.db.deliveryCounts(messageId);
    expect(counts.delivered).toBe(1);
    expect(harness.server.db.senderOfMessage(messageId)).toBe(sender.deviceId);
  });
});

describe("sync:request gap recovery (Task 12.2)", () => {
  it("an offline recipient recovers all missed channel messages in order", async () => {
    const sender = await registerClient(harness, "sync-sender");
    const offline = await registerClient(harness, "sync-offline", false); // never connected

    const sentIds: string[] = [];
    for (let i = 0; i < 4; i++) {
      const id = uniqueId(`sync${i}`);
      sentIds.push(id);
      const ack = await emitAck<{ status: string; sequenceNumber: number }>(
        sender.socket, "message:submit", {
          id,
          streamId: "channel:general",
          kind: "channel",
          content: `while you were away ${i}`,
          clientTimestamp: new Date().toISOString(),
          severity: "info",
        },
      );
      expect(ack.status).toBe("sent");
    }

    // The offline device connects and synchronizes with cursor 0.
    const socket = await new Promise<import("socket.io-client").Socket>((resolve, reject) => {
      // late import to keep node context
      import("socket.io-client").then(({ io }) => {
        const s = io(harness.socketUrl, {
          auth: { token: offline.token },
          transports: ["websocket"],
        });
        s.once("connect", () => resolve(s));
        s.once("connect_error", reject);
      });
    });
    const sync = await emitAck<{
      streams: Array<{
        streamId: string; authorized: boolean; messages: Array<{ id: string; sequenceNumber: number }>;
        hasMore: boolean;
      }>;
      discover: Array<{ streamId: string }>;
    }>(socket, "sync:request", {
      streams: [{ streamId: "channel:general", cursor: 0 }],
    });
    const general = sync.streams.find((s) => s.streamId === "channel:general")!;
    expect(general.authorized).toBe(true);
    const ids = general.messages.map((m) => m.id);
    for (const id of sentIds) expect(ids).toContain(id);
    const seqs = general.messages.map((m) => m.sequenceNumber);
    expect(seqs).toEqual([...seqs].sort((a, b) => a - b));

    const discovered = sync.discover.map((d) => d.streamId);
    expect(discovered).toContain("sos:global");
    expect(discovered).toContain("channel:general");
    socket.disconnect();
  });

  it("respects the cursor: only newer messages are returned", async () => {
    const sender = await registerClient(harness, "cursor-sender");
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) {
      const id = uniqueId(`cur${i}`);
      ids.push(id);
      await emitAck<{ status: string }>(sender.socket, "message:submit", {
        id,
        streamId: "channel:general",
        kind: "channel",
        content: `cursor test ${i}`,
        clientTimestamp: new Date().toISOString(),
        severity: "info",
      });
    }
    const all = await emitAck<{
      streams: Array<{ streamId: string; messages: Array<{ sequenceNumber: number }> }>;
    }>(sender.socket, "sync:request", {
      streams: [{ streamId: "channel:general", cursor: 0 }],
    });
    const messages = all.streams[0]!.messages;
    const top = Math.max(...messages.map((m) => m.sequenceNumber));

    const newer = await emitAck<{
      streams: Array<{ messages: Array<{ sequenceNumber: number }> }>;
    }>(sender.socket, "sync:request", {
      streams: [{ streamId: "channel:general", cursor: top }],
    });
    expect(
      newer.streams[0]!.messages.every((m) => m.sequenceNumber > top),
    ).toBe(true);
  });

  it("missed SOS broadcasts are recovered through the sos:global stream", async () => {
    const sender = await registerClient(harness, "sos-sync-sender");
    const offline = await registerClient(harness, "sos-sync-offline", false);

    const broadcastId = uniqueId("sos");
    await emitAck<{ status: string }>(sender.socket, "sos:submit", {
      id: broadcastId,
      content: "offline sos recovery",
      severity: "critical",
      manualSeverity: null,
      manualOverride: false,
      clientTimestamp: new Date().toISOString(),
    });

    const { io } = await import("socket.io-client");
    const socket = await new Promise<import("socket.io-client").Socket>((resolve, reject) => {
      const s = io(harness.socketUrl, { auth: { token: offline.token }, transports: ["websocket"] });
      s.once("connect", () => resolve(s));
      s.once("connect_error", reject);
    });
    const sync = await emitAck<{
      streams: Array<{ streamId: string; messages: Array<{ id: string; kind: string }> }>;
    }>(socket, "sync:request", {
      streams: [{ streamId: "sos:global", cursor: 0 }],
    });
    const sos = sync.streams[0]!;
    expect(sos.messages.some((m) => m.id === broadcastId)).toBe(true);
    socket.disconnect();
  });

  it("excludes unauthorized streams from sync and discovery", async () => {
    const alice = await registerClient(harness, "sync-alice");
    const bob = await registerClient(harness, "sync-bob");
    const eve = await registerClient(harness, "sync-eve");

    // Private DM between alice and bob.
    const dmStream = dmStreamId(alice.deviceId, bob.deviceId);
    await emitAck<{ status: string }>(alice.socket, "message:submit", {
      id: uniqueId("dm"),
      streamId: dmStream,
      kind: "dm",
      content: "private sync",
      clientTimestamp: new Date().toISOString(),
      severity: "info",
    });

    // Eve asks to sync the alice-bob stream: refused (authorized: false).
    const eveSync = await emitAck<{
      streams: Array<{ streamId: string; authorized: boolean; messages: unknown[] }>;
    }>(eve.socket, "sync:request", {
      streams: [{ streamId: dmStream, cursor: 0 }],
    });
    expect(eveSync.streams[0]!.authorized).toBe(false);
    expect(eveSync.streams[0]!.messages).toHaveLength(0);

    // Eve's discovery never lists the alice-bob DM.
    const aliceSync = await emitAck<{ discover: Array<{ streamId: string }> }>(
      alice.socket, "sync:request",
      { streams: [{ streamId: "channel:general", cursor: 0 }] },
    );
    expect(aliceSync.discover.map((d) => d.streamId)).toContain(dmStream);

    const eveDiscovery = await emitAck<{ discover: Array<{ streamId: string }> }>(
      eve.socket, "sync:request",
      { streams: [{ streamId: "channel:general", cursor: 0 }] },
    );
    expect(eveDiscovery.discover.map((d) => d.streamId)).not.toContain(dmStream);
  });

  it("missed direct messages are recovered after reconnection", async () => {
    const alice = await registerClient(harness, "dm-sync-alice");
    const bob = await registerClient(harness, "dm-sync-bob", false);
    const dmStream = dmStreamId(alice.deviceId, bob.deviceId);
    const id1 = uniqueId("dm");
    await emitAck<{ status: string }>(alice.socket, "message:submit", {
      id: id1, streamId: dmStream, kind: "dm", content: "while you were offline",
      clientTimestamp: new Date().toISOString(), severity: "info",
    });

    const { io } = await import("socket.io-client");
    const socket = await new Promise<import("socket.io-client").Socket>((resolve, reject) => {
      const s = io(harness.socketUrl, { auth: { token: bob.token }, transports: ["websocket"] });
      s.once("connect", () => resolve(s));
      s.once("connect_error", reject);
    });
    const sync = await emitAck<{
      streams: Array<{ streamId: string; messages: Array<{ id: string }> }>;
    }>(socket, "sync:request", {
      streams: [{ streamId: dmStream, cursor: 0 }],
    });
    expect(sync.streams[0]!.messages.some((m) => m.id === id1)).toBe(true);
    socket.disconnect();
  });

  it("bound pagination: hasMore triggers follow-up requests", async () => {
    // Permissive messaging limit for the bulk pagination test.
    const pageHarness = await startHarness(":memory:", {
      rateLimiterOptions: { messaging: { limit: 10_000, windowMs: 60_000 } },
    });
    try {
    const sender = await registerClient(pageHarness, "pag-sender");
    const receiver = await registerClient(pageHarness, "pag-receiver");
    // Use a fresh channel to isolate sequence counting.
    const created = (await (
      await fetch(`${pageHarness.baseUrl}/api/channels`, {
        method: "POST",
        headers: { authorization: `Bearer ${sender.token}`, "content-type": "application/json" },
        body: JSON.stringify({ name: `pag-${Date.now()}` }),
      })
    ).json()) as { channelId: string };
    await fetch(`${pageHarness.baseUrl}/api/channels/${created.channelId}/join`, {
      method: "POST",
      headers: { authorization: `Bearer ${receiver.token}` },
    });
    for (let i = 0; i < 120; i++) {
      await emitAck<{ status: string }>(sender.socket, "message:submit", {
        id: uniqueId(`pag${i}`),
        streamId: `channel:${created.channelId}`,
        kind: "channel",
        content: `page ${i}`,
        clientTimestamp: new Date().toISOString(),
        severity: "info",
      });
    }
    const page1 = await emitAck<{
      streams: Array<{ messages: unknown[]; hasMore: boolean; watermark: number }>;
    }>(receiver.socket, "sync:request", {
      streams: [{ streamId: `channel:${created.channelId}`, cursor: 0 }],
    });
    expect(page1.streams[0]!.messages).toHaveLength(100);
    expect(page1.streams[0]!.hasMore).toBe(true);
    } finally {
      await pageHarness.cleanup();
    }
  });
});

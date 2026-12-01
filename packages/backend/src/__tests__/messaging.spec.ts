/** Messaging pipeline: submit, broadcast, idempotency, DM auth (Tasks 10.1-10.3; Req 3.x, 8.8, 5.x). */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { dmStreamId } from "@deadnet/shared";
import {
  authHeaders,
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

describe("channel messaging between two devices", () => {
  it("delivers a submitted message to the other member with sequence", async () => {
    const alice = await registerClient(harness, "alice");
    const bob = await registerClient(harness, "bob");
    const received = waitFor<{ id: string; content: string; sequenceNumber: number; streamId: string; senderUsername: string }>(
      bob.socket,
      "message:new",
    );

    const messageId = uniqueId();
    const ack = await emitAck<{ status: string; sequenceNumber: number; serverTimestamp: string }>(
      alice.socket,
      "message:submit",
      {
        id: messageId,
        streamId: "channel:general",
        kind: "channel",
        content: "x".repeat(1024), // 1 KB payload
        clientTimestamp: new Date().toISOString(),
        severity: "info",
      },
    );
    expect(ack.status).toBe("sent");
    expect(ack.sequenceNumber).toBeGreaterThanOrEqual(1);
    expect(ack.serverTimestamp).toBeDefined();

    const delivered = await received;
    expect(delivered.id).toBe(messageId);
    expect(delivered.content).toHaveLength(1024);
    expect(delivered.senderUsername).toBe("alice");
    expect(delivered.streamId).toBe("channel:general");
  });

  it("rejects messages to channels the sender has not joined", async () => {
    const creator = await registerClient(harness, "dm-owner-a");
    const stranger = await registerClient(harness, "dm-stranger-a");
    const created = (await (
      await fetch(`${harness.baseUrl}/api/channels`, {
        method: "POST",
        headers: { ...authHeaders(creator.token), "content-type": "application/json" },
        body: JSON.stringify({ name: "closed-channel" }),
      })
    ).json()) as { channelId: string };

    const ack = await emitAck<{ error: { code: string } }>(
      stranger.socket,
      "message:submit",
      {
        id: uniqueId(),
        streamId: `channel:${created.channelId}`,
        kind: "channel",
        content: "sneaky",
        clientTimestamp: new Date().toISOString(),
        severity: "info",
      },
    );
    expect(ack.error.code).toBe("FORBIDDEN");
  });

  it("validates submission payloads", async () => {
    const client = await registerClient(harness, "validator");
    const ack = await emitAck<{ error: { code: string } }>(
      client.socket,
      "message:submit",
      {
        id: uniqueId(),
        streamId: "channel:general",
        kind: "channel",
        content: "", // empty
        clientTimestamp: new Date().toISOString(),
        severity: "info",
      },
    );
    expect(ack.error.code).toBe("VALIDATION_ERROR");
  });
});

describe("idempotent submission (Task 10.2; Properties 5/6)", () => {
  it("duplicate submission (same sender, identical payload) returns the original ack without rebroadcast", async () => {
    const alice = await registerClient(harness, "idem-alice");
    const bob = await registerClient(harness, "idem-bob");
    const messageId = uniqueId();
    const payload = {
      id: messageId,
      streamId: "channel:general",
      kind: "channel",
      content: "idempotent hello",
      clientTimestamp: new Date().toISOString(),
      severity: "info",
    };

    const first = await emitAck<{ status: string; sequenceNumber: number }>(
      alice.socket, "message:submit", payload,
    );
    expect(first.status).toBe("sent");

    // Let the original broadcast settle, then start counting.
    await new Promise((r) => setTimeout(r, 300));
    let broadcasts = 0;
    bob.socket.on("message:new", () => broadcasts++);

    const second = await emitAck<{
      status: string; sequenceNumber: number; duplicate?: boolean;
    }>(alice.socket, "message:submit", payload);
    expect(second.status).toBe("sent");
    expect(second.duplicate).toBe(true);
    expect(second.sequenceNumber).toBe(first.sequenceNumber);

    await new Promise((r) => setTimeout(r, 300));
    expect(broadcasts).toBe(0); // no rebroadcast of persisted duplicate
  });

  it("conflicting payload with an existing identifier is rejected with ID_CONFLICT", async () => {
    const alice = await registerClient(harness, "conflict-alice");
    const payload = (content: string) => ({
      id: "conflict-msg-000001",
      streamId: "channel:general",
      kind: "channel",
      content,
      clientTimestamp: new Date().toISOString(),
      severity: "info",
    });
    const first = await emitAck<{ status: string }>(
      alice.socket, "message:submit", payload("original content"),
    );
    expect(first.status).toBe("sent");

    const conflict = await emitAck<{ error: { code: string } }>(
      alice.socket, "message:submit", payload("tampered content"),
    );
    expect(conflict.error.code).toBe("ID_CONFLICT");
  });

  it("identifier reuse by a different sender is rejected with ID_CONFLICT", async () => {
    const alice = await registerClient(harness, "hijack-alice");
    const mallory = await registerClient(harness, "hijack-mallory");
    const sharedId = "hijack-msg-0000001";
    const ack1 = await emitAck<{ status: string }>(alice.socket, "message:submit", {
      id: sharedId,
      streamId: "channel:general",
      kind: "channel",
      content: "legit",
      clientTimestamp: new Date().toISOString(),
      severity: "info",
    });
    expect(ack1.status).toBe("sent");

    const ack2 = await emitAck<{ error: { code: string } }>(mallory.socket, "message:submit", {
      id: sharedId,
      streamId: "channel:general",
      kind: "channel",
      content: "legit",
      clientTimestamp: new Date().toISOString(),
      severity: "info",
    });
    expect(ack2.error.code).toBe("ID_CONFLICT");
  });

  it("lost-acknowledge retries are safe", async () => {
    const alice = await registerClient(harness, "retry-alice");
    const payload = {
      id: "retry-msg-00000001",
      streamId: "channel:general",
      kind: "channel",
      content: "retry me",
      clientTimestamp: new Date().toISOString(),
      severity: "info",
    };
    // Simulate a lost first ack by submitting and ignoring the response.
    await new Promise<void>((resolve) => {
      alice.socket.emit("message:submit", payload, () => resolve());
    });
    const retry = await emitAck<{ status: string; duplicate?: boolean }>(
      alice.socket, "message:submit", payload,
    );
    expect(retry.status).toBe("sent");
    expect(retry.duplicate).toBe(true);
  });
});

describe("direct messaging and three-device authorization (Task 10.3; Req 5.1-5.3)", () => {
  it("delivers DMs only to the conversation participant", async () => {
    const alice = await registerClient(harness, "dm-alice");
    const bob = await registerClient(harness, "dm-bob");
    const eve = await registerClient(harness, "dm-eve");

    let eveSawMessage = false;
    eve.socket.on("message:new", () => (eveSawMessage = true));

    const received = waitFor<{ id: string; streamId: string }>(bob.socket, "message:new");
    const streamId = dmStreamId(alice.deviceId, bob.deviceId);
    const ack = await emitAck<{ status: string }>(alice.socket, "message:submit", {
      id: uniqueId("dm"),
      streamId,
      kind: "dm",
      content: "private: meet at the school",
      clientTimestamp: new Date().toISOString(),
      severity: "info",
    });
    expect(ack.status).toBe("sent");

    const delivered = await received;
    expect(delivered.streamId).toBe(streamId);
    await new Promise((r) => setTimeout(r, 300));
    expect(eveSawMessage).toBe(false); // third device never receives the DM
  });

  it("third-party devices cannot read another pair's DM history", async () => {
    const alice = await registerClient(harness, "hist-alice");
    const bob = await registerClient(harness, "hist-bob");
    const eve = await registerClient(harness, "hist-eve");

    const streamId = dmStreamId(alice.deviceId, bob.deviceId);
    await emitAck<{ status: string }>(alice.socket, "message:submit", {
      id: uniqueId("dm"),
      streamId,
      kind: "dm",
      content: "secret conversation",
      clientTimestamp: new Date().toISOString(),
      severity: "info",
    });

    const aliceHistory = await fetch(
      `${harness.baseUrl}/api/dms/${bob.deviceId}/history`,
      { headers: authHeaders(alice.token) },
    );
    expect(aliceHistory.status).toBe(200);
    const body = (await aliceHistory.json()) as { streamId: string; messages: unknown[] };
    expect(body.streamId).toBe(streamId);
    expect(body.messages).toHaveLength(1);

    // The endpoint derives the stream from the REQUESTER, so Eve can never
    // reach the alice-bob conversation: her requests resolve to dm(eve, X).
    const eveAskingAboutAlice = await fetch(
      `${harness.baseUrl}/api/dms/${alice.deviceId}/history`,
      { headers: authHeaders(eve.token) },
    );
    expect(eveAskingAboutAlice.status).toBe(200);
    const eveBody = (await eveAskingAboutAlice.json()) as {
      streamId: string; messages: Array<{ content: string }>;
    };
    expect(eveBody.streamId).toBe(dmStreamId(eve.deviceId, alice.deviceId));
    expect(eveBody.messages).toHaveLength(0); // eve has no DMs with alice

    const eveAskingAboutBob = await fetch(
      `${harness.baseUrl}/api/dms/${bob.deviceId}/history`,
      { headers: authHeaders(eve.token) },
    );
    expect(eveAskingAboutBob.status).toBe(200);
    const eveBobBody = (await eveAskingAboutBob.json()) as {
      streamId: string; messages: Array<{ content: string }>;
    };
    expect(eveBobBody.messages.every((m) => m.content !== "secret conversation")).toBe(true);
  });

  it("eavesdroppers cannot submit into a DM stream they are not part of", async () => {
    const alice = await registerClient(harness, "evdm-alice");
    const bob = await registerClient(harness, "evdm-bob");
    const eve = await registerClient(harness, "evdm-eve");
    const streamId = dmStreamId(alice.deviceId, bob.deviceId);
    const ack = await emitAck<{ error?: { code: string }; status?: string }>(
      eve.socket, "message:submit", {
        id: uniqueId("dm"),
        streamId,
        kind: "dm",
        content: "injected",
        clientTimestamp: new Date().toISOString(),
        severity: "info",
      },
    );
    expect(ack.error?.code).toBe("FORBIDDEN");
  });
});

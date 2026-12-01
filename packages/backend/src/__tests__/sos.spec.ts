/** SOS broadcasts: persistence, distribution, human acks (Tasks 11.1-11.2; Req 6.x, 18.x). */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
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

interface SosNewEvent {
  id: string;
  severity: string;
  manualSeverity: string | null;
  sequenceNumber: number;
  content: string;
}

describe("sos:submit", () => {
  it("persists, acknowledges and distributes an SOS to all devices", async () => {
    const sender = await registerClient(harness, "sos-sender");
    const other = await registerClient(harness, "sos-other");
    const received = waitFor<SosNewEvent>(other.socket, "sos:new");

    const broadcastId = uniqueId("sos");
    const ack = await emitAck<{ status: string; sequenceNumber: number }>(
      sender.socket, "sos:submit", {
        id: broadcastId,
        content: "trapped in the basement, need help",
        severity: "life-threatening",
        manualSeverity: null,
        manualOverride: false,
        clientTimestamp: new Date().toISOString(),
      },
    );
    expect(ack.status).toBe("sent");
    expect(ack.sequenceNumber).toBeGreaterThanOrEqual(1);

    const event = await received;
    expect(event.id).toBe(broadcastId);
    expect(event.severity).toBe("life-threatening");

    const list = (await (
      await fetch(`${harness.baseUrl}/api/sos`, { headers: authHeaders(other.token) })
    ).json()) as { broadcasts: Array<{ id: string; severity: string }> };
    expect(list.broadcasts.some((b) => b.id === broadcastId)).toBe(true);
  });

  it("rejects invalid severity with a descriptive validation error", async () => {
    const sender = await registerClient(harness, "sos-invalid");
    const ack = await emitAck<{ error: { code: string; message: string } }>(
      sender.socket, "sos:submit", {
        id: uniqueId("sos"),
        content: "unknown severity",
        severity: "super-bad",
        manualSeverity: null,
        manualOverride: false,
        clientTimestamp: new Date().toISOString(),
      },
    );
    expect(ack.error.code).toBe("VALIDATION_ERROR");
  });

  it("never downgrades a manually selected severity", async () => {
    const sender = await registerClient(harness, "sos-override");
    const listener = await registerClient(harness, "sos-override-listener");
    const received = waitFor<SosNewEvent>(listener.socket, "sos:new");

    const broadcastId = uniqueId("sos");
    const ack = await emitAck<{ status: string }>(
      sender.socket, "sos:submit", {
        id: broadcastId,
        content: "fire on the third floor",
        severity: "critical",
        suggestedSeverity: "warning", // classifier would have said warning
        manualOverride: true,
        manualSeverity: null,
        clientTimestamp: new Date().toISOString(),
      },
    );
    expect(ack.status).toBe("sent");
    const event = await received;
    expect(event.severity).toBe("critical"); // user's choice preserved
    expect(event.manualSeverity).toBe("critical");
  });

  it("duplicate SOS submission is idempotent without redistribution", async () => {
    const sender = await registerClient(harness, "sos-dup-sender");
    const listener = await registerClient(harness, "sos-dup-listener");
    let broadcasts = 0;
    listener.socket.on("sos:new", () => broadcasts++);

    const payload = {
      id: "sos-dup-000000001",
      content: "duplicate sos",
      severity: "warning",
      manualSeverity: null,
      manualOverride: false,
      clientTimestamp: new Date().toISOString(),
    };
    const first = await emitAck<{ status: string }>(sender.socket, "sos:submit", payload);
    expect(first.status).toBe("sent");
    const second = await emitAck<{ status: string; duplicate?: boolean }>(
      sender.socket, "sos:submit", payload,
    );
    expect(second.status).toBe("sent");
    expect(second.duplicate).toBe(true);
    await new Promise((r) => setTimeout(r, 300));
    expect(broadcasts).toBe(1);
  });
});

describe("sos:acknowledge (human, separate from delivery receipts)", () => {
  it("records a human acknowledgement idempotently and reports counts", async () => {
    const sender = await registerClient(harness, "hak-sender");
    const responder = await registerClient(harness, "hak-responder");
    const responder2 = await registerClient(harness, "hak-responder-2");

    const broadcastId = uniqueId("sos");
    await emitAck<{ status: string }>(sender.socket, "sos:submit", {
      id: broadcastId,
      content: "need water purification tablets",
      severity: "critical",
      manualSeverity: null,
      manualOverride: false,
      clientTimestamp: new Date().toISOString(),
    });

    const ackEvent = waitFor<{
      broadcastId: string; acknowledgedCount: number;
    }>(responder.socket, "sos:acknowledged");

    const ack = await emitAck<{ ok: boolean; acknowledgedAt: string }>(
      responder.socket, "sos:acknowledge", { broadcastId },
    );
    expect(ack.ok).toBe(true);
    expect(ack.acknowledgedAt).toBeDefined();

    const event = await ackEvent;
    expect(event.broadcastId).toBe(broadcastId);
    expect(event.acknowledgedCount).toBe(1);

    // Repeated ack is idempotent.
    const repeat = await emitAck<{ ok: boolean; acknowledgedAt: string }>(
      responder.socket, "sos:acknowledge", { broadcastId },
    );
    expect(repeat.acknowledgedAt).toBe(ack.acknowledgedAt);

    // Second device acknowledges too.
    const ack2 = await emitAck<{ ok: boolean }>(
      responder2.socket, "sos:acknowledge", { broadcastId },
    );
    expect(ack2.ok).toBe(true);

    // Human acks are NOT delivery records (separate channels).
    const record = harness.server.db.getDeliveryRecord(broadcastId, responder.deviceId);
    expect(record?.acknowledged_at).toBeNull(); // device receipt still pending
  });

  it("rejects acknowledgements of unknown broadcasts", async () => {
    const client = await registerClient(harness, "hak-unknown");
    const ack = await emitAck<{ error: { code: string } }>(
      client.socket, "sos:acknowledge", { broadcastId: "nonexistent0001" },
    );
    expect(ack.error.code).toBe("NOT_FOUND");
  });
});

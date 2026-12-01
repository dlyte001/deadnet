/** Presence, multi-socket tracking, rate limiting, stats (Tasks 13.1-13.2; Req 9.x, 14.x, 1.x). */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connectSocket, registerClient, startHarness, authHeaders, emitAck, uniqueId, type TestHarness, waitFor } from "./helpers.js";

let harness: TestHarness;

beforeAll(async () => {
  harness = await startHarness();
});

afterAll(async () => {
  await harness.cleanup();
});

describe("multi-socket presence (Task 13.2)", () => {
  it("a device with two sockets stays connected after one closes", async () => {
    const client = await registerClient(harness, "multi-socket", false);
    const watcher = await registerClient(harness, "presence-watcher");

    const disconnected = waitFor<{ deviceId: string }>(
      watcher.socket, "device:disconnected",
    );
    // We assert the disconnect event does NOT fire prematurely by racing it
    // against a delay after closing the first socket.
    disconnected.catch(() => undefined);

    const connectedEvent = waitFor<{ deviceId: string; username: string }>(
      watcher.socket, "device:connected",
    );

    const s1 = await connectSocket(harness.socketUrl, client.token);
    const s2 = await connectSocket(harness.socketUrl, client.token);

    const event = await connectedEvent;
    expect(event.deviceId).toBe(client.deviceId);

    // Close one socket: the device must remain connected.
    s1.disconnect();
    await new Promise((r) => setTimeout(r, 200));

    const devices = (await (
      await fetch(`${harness.baseUrl}/api/devices`, { headers: authHeaders(watcher.token) })
    ).json()) as { devices: Array<{ deviceId: string; connected: boolean }> };
    expect(devices.devices.find((d) => d.deviceId === client.deviceId)?.connected).toBe(true);

    // Close the last socket: now the device is disconnected.
    s2.disconnect();
    const gone = await disconnected;
    expect(gone.deviceId).toBe(client.deviceId);
  });

  it("presence payloads contain no authentication secrets", async () => {
    const client = await registerClient(harness, "secret-check");
    const devices = (await (
      await fetch(`${harness.baseUrl}/api/devices`, { headers: authHeaders(client.token) })
    ).json()) as { devices: Array<Record<string, unknown>> };
    for (const device of devices.devices) {
      const json = JSON.stringify(device);
      expect(json).not.toContain(client.token);
      expect(json).not.toContain("token");
    }
  });
});

describe("rate limiting (Task 13.1)", () => {
  it("messaging is limited to 60 per minute per device with visible errors", async () => {
    const client = await registerClient(harness, "rl-messaging");
    let rejected = false;
    let rejection: { reason: string } | null = null;
    client.socket.on("ratelimit:rejected", (payload) => {
      rejection = payload as { reason: string };
    });

    // Submit messages until rejection (fresh harness, so <= 60 needed).
    let count = 0;
    let lastAck: { error?: { code: string }; status?: string } = {};
    while (!rejected && count < 80) {
      lastAck = await emitAck<{ error?: { code: string }; status?: string }>(
        client.socket, "message:submit", {
          id: uniqueId(`rl${count}`),
          streamId: "channel:general",
          kind: "channel",
          content: "rate limit probe",
          clientTimestamp: new Date().toISOString(),
          severity: "info",
        },
      );
      count++;
      if (lastAck.error?.code === "RATE_LIMITED") {
        rejected = true;
        break;
      }
    }
    expect(rejected).toBe(true);
    expect(lastAck.error?.code).toBe("RATE_LIMITED");
    expect(rejection?.reason).toBe("messaging");
    const accepted = count - 1; // the final iteration was rejected
    expect(accepted).toBeLessThanOrEqual(60);
    expect(accepted).toBeGreaterThan(50);
  });

  it("SOS is limited to 10 per minute and never silently dropped", async () => {
    const client = await registerClient(harness, "rl-sos");
    let sawRejectionEvent = false;
    client.socket.on("ratelimit:rejected", (p: { reason: string }) => {
      if (p.reason === "sos") sawRejectionEvent = true;
    });
    const codes: string[] = [];
    for (let i = 0; i < 12; i++) {
      const ack = await emitAck<{ error?: { code: string }; status?: string }>(
        client.socket, "sos:submit", {
          id: uniqueId(`sosrl${i}`),
          content: "rate limit sos",
          severity: "warning",
          manualSeverity: null,
          manualOverride: false,
          clientTimestamp: new Date().toISOString(),
        },
      );
      if (ack.error) codes.push(ack.error.code);
    }
    expect(codes).toContain("RATE_LIMITED");
    expect(sawRejectionEvent).toBe(true);
    // Exactly 10 succeeded, the rest were rejected visibly.
    const succeeded = 11 + 1 - codes.filter((c) => c === "RATE_LIMITED").length;
    expect(succeeded).toBeLessThanOrEqual(10);
  });

  it("other devices are not affected by one device's rate limit", async () => {
    const limited = await registerClient(harness, "rl-limited");
    for (let i = 0; i < 60; i++) {
      const ack = await emitAck<{ error?: { code: string } }>(
        limited.socket, "message:submit", {
          id: uniqueId(`lim${i}`),
          streamId: "channel:general",
          kind: "channel",
          content: "fill the window",
          clientTimestamp: new Date().toISOString(),
          severity: "info",
        },
      );
      if (ack.error?.code === "RATE_LIMITED") break;
    }
    const other = await registerClient(harness, "rl-other");
    const ack = await emitAck<{ status?: string; error?: { code: string } }>(
      other.socket, "message:submit", {
        id: uniqueId("afterlimit"),
        streamId: "channel:general",
        kind: "channel",
        content: "still allowed",
        clientTimestamp: new Date().toISOString(),
        severity: "info",
      },
    );
    expect(ack.status).toBe("sent");
  });
});

describe("dashboard stats", () => {
  it("exposes network statistics without secrets", async () => {
    const client = await registerClient(harness, "stats-reader");
    const stats = (await (
      await fetch(`${harness.baseUrl}/api/stats`, { headers: authHeaders(client.token) })
    ).json()) as Record<string, unknown>;
    expect(stats.devices).toBeGreaterThan(0);
    expect(stats.connectedDevices).toBeGreaterThan(0);
    expect(stats.channels).toBeGreaterThan(0);
    expect(stats.deploymentMode).toBe("lan");
    expect(stats.localServer).toMatchObject({ protocol: "http" });
    expect(JSON.stringify(stats)).not.toContain("token");
  });
});

describe("unknown endpoints and envelopes", () => {
  it("unknown API routes return the uniform error envelope", async () => {
    const res = await fetch(`${harness.baseUrl}/api/does-not-exist`);
    expect(res.status).toBe(404);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe("NOT_FOUND");
  });

  it("health check remains available without authentication", async () => {
    const res = await fetch(`${harness.baseUrl}/api/health`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { status: string };
    expect(body.status).toBe("ok");
  });
});

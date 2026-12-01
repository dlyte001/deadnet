/** Registration, token auth, reconnection, username change (Tasks 8.1-8.3; Req 2.x). */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connectSocket, registerClient, startHarness, authHeaders, type TestHarness } from "./helpers.js";

let harness: TestHarness;

beforeAll(async () => {
  harness = await startHarness();
});

afterAll(async () => {
  await harness.cleanup();
});

describe("POST /api/register", () => {
  it("registers a device and returns the raw token exactly once", async () => {
    const res = await fetch(`${harness.baseUrl}/api/register`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "survivor-one" }),
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as { deviceId: string; token: string; username: string };
    expect(body.deviceId).toMatch(/^dev[0-9a-f]{16}$/);
    expect(body.token).toMatch(/^[0-9a-f]{64}$/);
    expect(body.username).toBe("survivor-one");
  });

  it("rejects invalid usernames", async () => {
    for (const username of ["", "  ", "x".repeat(33), "bad<script>"]) {
      const res = await fetch(`${harness.baseUrl}/api/register`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ username }),
      });
      expect(res.status).toBe(400);
      const body = (await res.json()) as { error: { code: string } };
      expect(body.error.code).toBe("VALIDATION_ERROR");
    }
  });

  it("malformed JSON bodies do not crash the server", async () => {
    const res = await fetch(`${harness.baseUrl}/api/register`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "not json at all",
    });
    expect([400, 500]).toContain(res.status);
    // Server still healthy.
    const health = await fetch(`${harness.baseUrl}/api/health`);
    expect(health.status).toBe(200);
  });

  it("enforces the registration rate limit (10/min per origin)", async () => {
    const strict = await startHarness(":memory:", { strictRegistration: true });
    try {
    for (let i = 0; i < 10; i++) {
      const res = await fetch(`${strict.baseUrl}/api/register`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ username: `ratelimit-${i}` }),
      });
      expect(res.status).toBe(201);
    }
    const rejected = await fetch(`${strict.baseUrl}/api/register`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "ratelimit-over" }),
    });
    expect(rejected.status).toBe(429);
    const body = (await rejected.json()) as { error: { code: string } };
    expect(body.error.code).toBe("RATE_LIMITED");
    } finally {
      await strict.cleanup();
    }
  });
});

describe("token authentication", () => {
  it("invalid tokens are rejected by REST and socket", async () => {
    const res = await fetch(`${harness.baseUrl}/api/devices`, {
      headers: authHeaders("0".repeat(64)),
    });
    expect(res.status).toBe(401);

    await expect(
      connectSocket(harness.socketUrl, "0".repeat(64)),
    ).rejects.toThrow(/AUTH_INVALID/);
  });

  it("missing bearer headers are rejected", async () => {
    const res = await fetch(`${harness.baseUrl}/api/devices`);
    expect(res.status).toBe(401);
  });

  it("authenticated reconnection resumes identity", async () => {
    const client = await registerClient(harness, "reconnect-user", false);
    await connectSocket(harness.socketUrl, client.token);
    const res = await fetch(`${harness.baseUrl}/api/devices`, {
      headers: authHeaders(client.token),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { devices: Array<{ deviceId: string }> };
    expect(body.devices.some((d) => d.deviceId === client.deviceId)).toBe(true);
  });
});

describe("username change", () => {
  it("changes the username with a valid token", async () => {
    const client = await registerClient(harness, "name-change", false);
    const res = await fetch(`${harness.baseUrl}/api/username`, {
      method: "POST",
      headers: { ...authHeaders(client.token), "content-type": "application/json" },
      body: JSON.stringify({ username: "renamed" }),
    });
    expect(res.status).toBe(200);
    const devices = (await (
      await fetch(`${harness.baseUrl}/api/devices`, { headers: authHeaders(client.token) })
    ).json()) as { devices: Array<{ deviceId: string; username: string }> };
    expect(devices.devices.find((d) => d.deviceId === client.deviceId)?.username).toBe("renamed");
  });

  it("rejects username changes with invalid tokens or names", async () => {
    const client = await registerClient(harness, "name-change-2", false);
    const badToken = await fetch(`${harness.baseUrl}/api/username`, {
      method: "POST",
      headers: { ...authHeaders("1".repeat(64)), "content-type": "application/json" },
      body: JSON.stringify({ username: "ok-name" }),
    });
    expect(badToken.status).toBe(401);

    const badName = await fetch(`${harness.baseUrl}/api/username`, {
      method: "POST",
      headers: { ...authHeaders(client.token), "content-type": "application/json" },
      body: JSON.stringify({ username: "" }),
    });
    expect(badName.status).toBe(400);
  });
});

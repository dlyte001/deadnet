/** Channel endpoints, membership, history authorization (Tasks 9.1-9.2; Req 4.x, 5.1). */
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

describe("channels", () => {
  it("creates a channel and auto-joins the creator", async () => {
    const client = await registerClient(harness, "channel-creator");
    const res = await fetch(`${harness.baseUrl}/api/channels`, {
      method: "POST",
      headers: { ...authHeaders(client.token), "content-type": "application/json" },
      body: JSON.stringify({ name: "medical", description: "Medical coordination" }),
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as { channelId: string };
    expect(body.channelId).toMatch(/^ch[0-9a-f]{12}$/);

    const channels = (await (
      await fetch(`${harness.baseUrl}/api/channels`, { headers: authHeaders(client.token) })
    ).json()) as {
      channels: Array<{ name: string; joined: boolean; isDefault: boolean; memberCount: number }>;
    };
    const medical = channels.channels.find((c) => c.name === "medical");
    expect(medical?.joined).toBe(true);
    expect(channels.channels.find((c) => c.name === "general")?.isDefault).toBe(true);
  });

  it("rejects duplicate channel names", async () => {
    const client = await registerClient(harness, "channel-creator-2");
    await fetch(`${harness.baseUrl}/api/channels`, {
      method: "POST",
      headers: { ...authHeaders(client.token), "content-type": "application/json" },
      body: JSON.stringify({ name: "unique-channel" }),
    });
    const dup = await fetch(`${harness.baseUrl}/api/channels`, {
      method: "POST",
      headers: { ...authHeaders(client.token), "content-type": "application/json" },
      body: JSON.stringify({ name: "unique-channel" }),
    });
    expect(dup.status).toBe(409);
  });

  it("new devices are automatically members of the default general channel", async () => {
    const client = await registerClient(harness, "general-joiner");
    const channels = (await (
      await fetch(`${harness.baseUrl}/api/channels`, { headers: authHeaders(client.token) })
    ).json()) as { channels: Array<{ name: string; joined: boolean }> };
    expect(channels.channels.find((c) => c.name === "general")?.joined).toBe(true);
  });

  it("non-members cannot read channel history", async () => {
    const creator = await registerClient(harness, "history-owner");
    const outsider = await registerClient(harness, "history-outsider");
    const created = (await (
      await fetch(`${harness.baseUrl}/api/channels`, {
        method: "POST",
        headers: { ...authHeaders(creator.token), "content-type": "application/json" },
        body: JSON.stringify({ name: "private-ops" }),
      })
    ).json()) as { channelId: string };

    const forbidden = await fetch(
      `${harness.baseUrl}/api/channels/${created.channelId}/history`,
      { headers: authHeaders(outsider.token) },
    );
    expect(forbidden.status).toBe(403);
    const body = (await forbidden.json()) as { error: { code: string } };
    expect(body.error.code).toBe("FORBIDDEN");
  });

  it("joining and leaving channels updates access", async () => {
    const owner = await registerClient(harness, "join-owner");
    const joiner = await registerClient(harness, "join-joiner");
    const created = (await (
      await fetch(`${harness.baseUrl}/api/channels`, {
        method: "POST",
        headers: { ...authHeaders(owner.token), "content-type": "application/json" },
        body: JSON.stringify({ name: "joinable" }),
      })
    ).json()) as { channelId: string };

    const joined = await fetch(
      `${harness.baseUrl}/api/channels/${created.channelId}/join`,
      { method: "POST", headers: authHeaders(joiner.token) },
    );
    expect(joined.status).toBe(200);

    const history = await fetch(
      `${harness.baseUrl}/api/channels/${created.channelId}/history`,
      { headers: authHeaders(joiner.token) },
    );
    expect(history.status).toBe(200);

    await fetch(`${harness.baseUrl}/api/channels/${created.channelId}/leave`, {
      method: "POST",
      headers: authHeaders(joiner.token),
    });
    const afterLeave = await fetch(
      `${harness.baseUrl}/api/channels/${created.channelId}/history`,
      { headers: authHeaders(joiner.token) },
    );
    expect(afterLeave.status).toBe(403);
  });

  it("history is ordered by sequence with watermark and pagination", async () => {
    const sender = await registerClient(harness, "bulk-sender");
    const receiver = await registerClient(harness, "bulk-receiver");
    await fetch(`${harness.baseUrl}/api/channels/general/join`, {
      method: "POST",
      headers: authHeaders(receiver.token),
    });
    for (let i = 0; i < 5; i++) {
      const ack = await emitAck<{ status: string; sequenceNumber: number }>(
        sender.socket,
        "message:submit",
        {
          id: uniqueId(`bulk${i}`),
          streamId: "channel:general",
          kind: "channel",
          content: `bulk ${i}`,
          clientTimestamp: new Date().toISOString(),
          severity: "info",
        },
      );
      expect(ack.status).toBe("sent");
    }
    const history = (await (
      await fetch(`${harness.baseUrl}/api/channels/general/history?limit=3`, {
        headers: authHeaders(sender.token),
      })
    ).json()) as {
      watermark: number;
      hasMore: boolean;
      messages: Array<{ sequenceNumber: number; content: string }>;
    };
    expect(history.messages).toHaveLength(3);
    expect(history.hasMore).toBe(true);
    const seqs = history.messages.map((m) => m.sequenceNumber);
    expect(seqs).toEqual([...seqs].sort((a, b) => a - b));
    expect(history.watermark).toBeGreaterThanOrEqual(5);
  });

  it("channel:created events are broadcast to authenticated devices", async () => {
    const listener = await registerClient(harness, "channel-listener");
    const created = waitFor<{ channelId: string; name: string }>(
      listener.socket,
      "channel:created",
    );
    const creator = await registerClient(harness, "channel-creator-3");
    await fetch(`${harness.baseUrl}/api/channels`, {
      method: "POST",
      headers: { ...authHeaders(creator.token), "content-type": "application/json" },
      body: JSON.stringify({ name: "broadcast-test-channel" }),
    });
    const event = await created;
    expect(event.name).toBe("broadcast-test-channel");
    expect(event.channelId).toMatch(/^ch[0-9a-f]{12}$/);
  });
});

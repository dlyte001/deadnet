/** Focused regressions discovered during Phase 6 contract review. */
import { afterEach, beforeEach, expect, it } from "vitest";
import { dmStreamId } from "@deadnet/shared";
import { startHarness, registerClient, emitAck, uniqueId, connectSocket, authHeaders, type TestHarness, type TestClient } from "./helpers.js";
let h: TestHarness;
let clients: TestClient[];
beforeEach(async () => { h = await startHarness(); clients = []; });
afterEach(async () => { clients.forEach((client) => client.socket.disconnect()); await h.cleanup(); });
it("repairs sender delivery counts through sync even when its history cursor is already current", async () => {
  const a = await registerClient(h, "sender"), b = await registerClient(h, "recipient"); clients.push(a, b);
  const id = uniqueId();
  await emitAck(a.socket, "message:submit", { id, streamId: "channel:general", kind: "channel", content: "receipt recovery", severity: "info", clientTimestamp: new Date().toISOString() });
  await emitAck(b.socket, "ack:received", { messageId: id, streamId: "channel:general", kind: "device" });
  const result = await emitAck<{ streams: Array<{ statuses: Array<{ id: string; deliveredCount: number; recipientCount: number }> }> }>(a.socket, "sync:request", { streams: [{ streamId: "channel:general", cursor: 1 }] });
  expect(result.streams[0]?.statuses).toContainEqual(expect.objectContaining({ id, deliveredCount: 1, recipientCount: 1 }));
});
it("rejects SOS identifier reuse across message kinds or severity changes", async () => {
  const a = await registerClient(h, "sender"); clients.push(a);
  const id = uniqueId();
  await emitAck(a.socket, "message:submit", { id, streamId: "channel:general", kind: "channel", content: "same text", severity: "info", clientTimestamp: new Date().toISOString() });
  const response = await emitAck<{ error?: { code: string } }>(a.socket, "sos:submit", { id, content: "same text", severity: "critical", manualSeverity: null, clientTimestamp: new Date().toISOString() });
  expect(response.error?.code).toBe("ID_CONFLICT");
  const sos = { id: uniqueId(), content: "same text", severity: "info", manualSeverity: null, clientTimestamp: new Date().toISOString() };
  await emitAck(a.socket, "sos:submit", sos);
  const changed = await emitAck<{ error?: { code: string } }>(a.socket, "sos:submit", { ...sos, severity: "life-threatening" });
  expect(changed.error?.code).toBe("ID_CONFLICT");
});
it("rejects multibyte submissions over the 4096-byte application budget", async () => {
  const a = await registerClient(h, "sender"); clients.push(a);
  const response = await emitAck<{ error?: { code: string } }>(a.socket, "message:submit", { id: uniqueId(), streamId: "channel:general", kind: "channel", content: "災".repeat(1500), severity: "info", clientTimestamp: new Date().toISOString() });
  expect(response.error?.code).toBe("VALIDATION_ERROR");
});
it("does not leak another pair's receipt snapshot or message content", async () => {
  const a = await registerClient(h, "alice"), b = await registerClient(h, "bob"), c = await registerClient(h, "third"); clients.push(a, b, c);
  const streamId = dmStreamId(a.deviceId, b.deviceId);
  await emitAck(a.socket, "message:submit", { id: uniqueId(), streamId, kind: "dm", content: "private", severity: "info", clientTimestamp: new Date().toISOString() });
  const result = await emitAck<{ streams: Array<{ authorized: boolean; messages: unknown[]; statuses?: unknown[] }> }>(c.socket, "sync:request", { streams: [{ streamId, cursor: 1 }] });
  expect(result.streams[0]).toMatchObject({ authorized: false, messages: [] });
  expect(result.streams[0]?.statuses ?? []).toEqual([]);
});

it("updates channel authorization for every live tab on join and leave", async () => {
  const a = await registerClient(h, "creator"), b = await registerClient(h, "member"); clients.push(a, b);
  const second = await connectSocket(h.socketUrl, b.token);
  try {
    const created = await fetch(`${h.baseUrl}/api/channels`, { method: "POST", headers: { ...authHeaders(a.token), "content-type": "application/json" }, body: JSON.stringify({ name: "rescue", description: "" }) });
    const { channelId } = await created.json() as { channelId: string };
    const change = (action: string) => fetch(`${h.baseUrl}/api/channels/${channelId}/${action}`, { method: "POST", headers: authHeaders(b.token) });
    await change("join");
    const tracker = h.server.db;
    expect(tracker.isMember(b.deviceId, channelId)).toBe(true);
    // Receipt of the first event proves both existing sockets joined without reconnecting.
    const first = new Promise<void>((resolve) => b.socket.once("message:new", () => resolve()));
    const other = new Promise<void>((resolve) => second.once("message:new", () => resolve()));
    const submit = () => emitAck(a.socket, "message:submit", { id: uniqueId(), streamId: `channel:${channelId}`, kind: "channel", content: "joined", severity: "info", clientTimestamp: new Date().toISOString() });
    await submit(); await Promise.all([first, other]);
    await change("leave");
    const leaked: unknown[] = []; b.socket.on("message:new", (m) => leaked.push(m)); second.on("message:new", (m) => leaked.push(m));
    await submit();
    // A same-connection sync acknowledgement follows any erroneously emitted message.
    await Promise.all([b.socket, second].map((socket) => emitAck(socket, "sync:request", { streams: [{ streamId: `channel:${channelId}`, cursor: 0 }] })));
    expect(leaked).toEqual([]);
    expect(tracker.isMember(b.deviceId, channelId)).toBe(false);
  } finally { second.disconnect(); }
});

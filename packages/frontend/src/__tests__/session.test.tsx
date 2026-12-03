// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import type { Socket } from "socket.io-client";
import { AppProvider, useApp, type AppStore } from "../state/store.js";
import { openDeadnetDb } from "../lib/db.js";
import { message } from "./fixtures.js";

const mocks = vi.hoisted(() => ({ sockets: [] as Array<{ handlers: Map<string, Array<(...args: unknown[]) => unknown>>; socket: Socket }>, register: vi.fn(), stats: vi.fn(), channels: vi.fn(), devices: vi.fn() }));
vi.mock("../lib/api.js", () => ({ api: { register: mocks.register, stats: mocks.stats, channels: mocks.channels, devices: mocks.devices } }));
vi.mock("../lib/socket.js", async (load) => {
  const actual = await load<typeof import("../lib/socket.js")>();
  return { ...actual, connectSocket: vi.fn(() => {
    const handlers = new Map<string, Array<(...args: unknown[]) => unknown>>();
    const socket = {
      connected: false,
      on(event: string, fn: (...args: unknown[]) => unknown) { handlers.set(event, [...(handlers.get(event) ?? []), fn]); return socket; },
      listeners(event: string) { return handlers.get(event) ?? []; },
      removeAllListeners() { handlers.clear(); return socket; },
      connect: vi.fn(() => { socket.connected = true; return socket; }),
      disconnect: vi.fn(() => { socket.connected = false; return socket; }),
      emit(event: string, payload: { streams?: Array<{ streamId: string }> }, done?: (value: unknown) => void) {
        if (event === "sync:request") done?.({ streams: payload.streams?.map((s) => ({ streamId: s.streamId, authorized: true, messages: [], watermark: 0, hasMore: false })), discover: [] });
        if (event === "ack:received" || event === "sos:acknowledge") done?.({ ok: true });
        return socket;
      },
    };
    mocks.sockets.push({ handlers, socket: socket as unknown as Socket });
    return socket;
  }) };
});
let app: AppStore;
function Consumer() { app = useApp(); return <div>{app.phase} · {app.identity?.username} · {app.sosAlerts.length} SOS</div>; }
const identity = { deviceId: "device01", username: "Survivor", token: "a".repeat(64), registeredAt: new Date().toISOString(), authFailures: 0 };
async function emit(event: string, payload?: unknown) {
  await waitFor(() => expect(mocks.sockets.at(-1)?.handlers.has(event)).toBe(true));
  await act(async () => { for (const fn of mocks.sockets.at(-1)!.handlers.get(event) ?? []) await fn(payload); });
}
beforeEach(() => {
  localStorage.clear(); mocks.sockets.length = 0;
  mocks.channels.mockResolvedValue({ channels: [] }); mocks.devices.mockResolvedValue({ devices: [] }); mocks.stats.mockResolvedValue(null);
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true })));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
async function boot(stored = true) {
  const origin = `http://session-${Math.random().toString(16).slice(2)}.local`;
  localStorage.setItem("deadnet.backendUrl", origin);
  const db = await openDeadnetDb(origin);
  if (stored) await db.put("identity", identity, "device");
  render(<AppProvider><Consumer /></AppProvider>);
  await waitFor(() => expect(app.phase).toBe(stored ? "connecting" : "registering"));
  return { db, origin };
}
it("registration persists token in IndexedDB and stored identity bypasses registration", async () => {
  mocks.register.mockResolvedValue(identity);
  const { db } = await boot(false);
  await act(async () => { await app.register("Survivor"); });
  expect(await db.get("identity", "device")).toMatchObject({ deviceId: identity.deviceId, token: identity.token, username: identity.username });
  expect(localStorage.getItem("token")).toBeNull();
  await emit("hello"); expect(screen.getByText(/connected · Survivor/)).toBeTruthy();
  cleanup(); render(<AppProvider><Consumer /></AppProvider>);
  await waitFor(() => expect(app.phase).toBe("connecting"));
  expect(mocks.register).toHaveBeenCalledTimes(1);
});
it("three AUTH_INVALID errors persist failure count and offer reset; reset clears scoped data", async () => {
  const { db } = await boot();
  for (let n = 0; n < 3; n++) await emit("connect_error", new Error("AUTH_INVALID"));
  expect(app.phase).toBe("auth-failed");
  await waitFor(async () => expect((await db.get("identity", "device"))?.authFailures).toBe(3));
  await act(async () => { await app.resetIdentity(); });
  expect(app.phase).toBe("registering"); expect(await db.get("identity", "device")).toBeUndefined();
});
it("live messages, SOS, delivery status persist and backend switch isolates all state", async () => {
  const { db, origin } = await boot(); await emit("hello");
  await emit("message:new", message(1));
  await waitFor(async () => expect(await db.count("messages")).toBe(1));
  await emit("message:status", { id: "message-1", streamId: "channel:general", deliveredCount: 1, recipientCount: 2 });
  await waitFor(async () => expect((await db.get("messages", "message-1"))?.status).toBe("delivered"));
  await emit("sos:new", { ...message(1, "sos:global"), id: "sos-alert1" });
  await waitFor(() => expect(app.sosAlerts).toHaveLength(1));
  expect(await db.get("sos_broadcasts", "sos-alert1")).toBeDefined();
  await emit("sos:acknowledged", { broadcastId: "sos-alert1", acknowledgedBy: "device01", acknowledgedCount: 1 });
  await act(async () => { await app.setBackendUrl("http://different.local"); });
  await waitFor(() => expect(app.phase).toBe("registering"));
  expect(app.messages.size).toBe(0); expect(app.sosAlerts).toHaveLength(0); expect(app.outbox).toHaveLength(0);
  await act(async () => { await app.setBackendUrl(origin); });
  await waitFor(() => expect(app.sosAlerts).toHaveLength(1));
  expect(app.sosAlerts[0]?.humanAcknowledgedByMe).toBe(true);
});

it("authenticated presence events update devices immediately and reject stale snapshots", async () => {
  await boot(); await emit("hello");
  await waitFor(() => expect(app.presenceStatus).toBe("ready"));
  let resolveOld!: (result: { devices: Array<{ deviceId: string; username: string; connected: boolean }> }) => void;
  mocks.devices.mockImplementationOnce(() => new Promise((resolve) => { resolveOld = resolve; }));
  let staleRequest!: Promise<void>;
  await act(async () => { staleRequest = app.refreshDevices(); });
  mocks.devices.mockResolvedValue({ devices: [{ deviceId: "device02", username: "Two", connected: true }] });
  await emit("device:connected", { deviceId: "device02", username: "Two" });
  expect(app.devices.find((d) => d.deviceId === "device02")?.connected).toBe(true);
  await act(async () => { resolveOld({ devices: [] }); await staleRequest; });
  expect(app.devices.find((d) => d.deviceId === "device02")?.connected).toBe(true);
  mocks.devices.mockResolvedValue({ devices: [{ deviceId: "device02", username: "Two", connected: false }] });
  await emit("device:disconnected", { deviceId: "device02" });
  expect(app.devices.find((d) => d.deviceId === "device02")?.connected).toBe(false);
});

it("presence fetch failures are explicit and recover without discarding identity", async () => {
  await boot(); await emit("hello");
  await waitFor(() => expect(app.presenceStatus).toBe("ready"));
  mocks.devices.mockRejectedValueOnce(new Error("Presence unavailable"));
  await act(async () => { await app.refreshDevices(); });
  expect(app.presenceStatus).toBe("error"); expect(app.presenceError).toBe("Presence unavailable");
  expect(app.identity?.deviceId).toBe("device01");
  mocks.devices.mockResolvedValue({ devices: [] });
  await act(async () => { await app.refreshDevices(); });
  expect(app.presenceStatus).toBe("ready"); expect(app.presenceError).toBeNull();
});

it("keeps an unconfirmed human acknowledgement pending through reload and retries it", async () => {
  const { db } = await boot(); await emit("hello");
  await emit("sos:new", { ...message(1, "sos:global"), id: "pending-human-alert" });
  await waitFor(() => expect(app.sosAlerts).toHaveLength(1));
  const socket = mocks.sockets.at(-1)!.socket;
  const original = socket.emit.bind(socket);
  vi.spyOn(socket, "emit").mockImplementation(((event: string, payload: unknown, done?: (value: unknown) => void) => {
    if (event === "sos:acknowledge") { done?.({ error: { message: "Temporary failure" } }); return socket; }
    return original(event, payload, done);
  }) as typeof socket.emit);
  await act(async () => { await app.acknowledgeSos("pending-human-alert"); });
  expect((await db.get("sos_acknowledgements", "pending-human-alert"))?.confirmed).toBe(false);
  expect(app.sosAlerts[0]?.humanAcknowledgedByMe).toBe(false);
  cleanup(); render(<AppProvider><Consumer /></AppProvider>);
  await waitFor(() => expect(app.sosAlerts).toHaveLength(1));
  expect(app.sosAlerts[0]?.humanAcknowledgedByMe).toBe(false);
  await emit("hello");
  await waitFor(async () => expect((await db.get("sos_acknowledgements", "pending-human-alert"))?.confirmed).toBe(true));
  await waitFor(() => expect(app.sosAlerts[0]?.humanAcknowledgedByMe).toBe(true));
});

it("stops rejected hosted identities immediately, preserves drafts until reset, and stays stopped after reload", async () => {
  const { db } = await boot();
  await db.put("messages", message(1));
  await db.put("outbox", { id: "old-draft", streamId: "channel:general", kind: "channel", content: "Keep this draft", severity: "info", clientTimestamp: new Date().toISOString(), queueOrder: 1, createdAt: Date.now(), attempts: 0, lastError: null, state: "queued" });
  const rejection = Object.assign(new Error("AUTH_INVALID"), { data: { hostedIdentityRejected: true } });
  await emit("connect_error", rejection);
  expect(app.phase).toBe("auth-failed");
  expect(mocks.sockets.at(-1)!.socket.disconnect).toHaveBeenCalled();
  await waitFor(async () => expect((await db.get("identity", "device"))?.hostedIdentityRejected).toBe(true));
  expect(await db.count("messages")).toBe(1);
  const connections = mocks.sockets.length;
  cleanup(); render(<AppProvider><Consumer /></AppProvider>);
  await waitFor(() => expect(app.phase).toBe("auth-failed"));
  expect(mocks.sockets).toHaveLength(connections);
  expect(app.outbox.map(entry => entry.content)).toEqual(["Keep this draft"]);
  expect(await db.count("outbox")).toBe(1);
  const statsCalls = mocks.stats.mock.calls.length;
  await act(async () => { await app.refreshStats(); });
  expect(mocks.stats.mock.calls).toHaveLength(statsCalls);
  await act(async () => { await app.resetIdentity(); });
  expect(await db.count("messages")).toBe(0);
  expect(await db.count("outbox")).toBe(0);
  expect(app.phase).toBe("registering");
  mocks.register.mockResolvedValue({ ...identity, deviceId: "fresh-device", token: "b".repeat(64) });
  await act(async () => { await app.register("Survivor", "private-test-invite"); });
  expect(mocks.register).toHaveBeenLastCalledWith(expect.any(String), "Survivor", "private-test-invite");
  await emit("hello"); expect(app.phase).toBe("connected");
  expect(app.identity?.deviceId).toBe("fresh-device");
});

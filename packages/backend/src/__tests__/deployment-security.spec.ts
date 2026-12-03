/** Deployment boundary tests use real HTTP/socket traffic and disposable stores. */
import { afterEach, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import { io, type Socket } from "socket.io-client";
import { createDeadnetServer, type ServerEnv, type DeadnetServer } from "../server.js";
import { loadEnv } from "../env.js";
import { emitAck, uniqueId } from "./helpers.js";
let server: DeadnetServer | undefined;
const sockets: Socket[] = [];
afterEach(async () => { sockets.forEach(s => s.disconnect()); sockets.length = 0; await server?.close(); server = undefined; });
async function start(options: Partial<ServerEnv> = {}) {
  server = createDeadnetServer({ host: "127.0.0.1", port: 0, dbPath: ":memory:", staticDir: "/nonexistent", deploymentMode: "lan", trustProxy: false, ...options });
  await new Promise<void>(resolve => server!.httpServer.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.httpServer.address() as AddressInfo).port}`;
}
const hosted = { deploymentMode: "hosted" as const, publicOrigin: "https://demo.example.test", trustProxy: true, registrationMode: "invite" as const, registrationCode: "test-invitation-not-a-real-secret" };
const headers = { "content-type": "application/json", "x-forwarded-proto": "https", origin: hosted.publicOrigin };
async function register(base: string, extraHeaders = headers, registrationCode: string | undefined = hosted.registrationCode) {
  return fetch(`${base}/api/register`, { method: "POST", headers: extraHeaders, body: JSON.stringify({ username: "Judge", registrationCode }) });
}
function connect(base: string, token: string, origin: string) {
  const socket = io(base, { transports: ["websocket"], reconnection: false, auth: { token }, extraHeaders: { Origin: origin, "X-Forwarded-Proto": "https" } }); sockets.push(socket);
  return new Promise<Socket>((resolve, reject) => { socket.once("connect", () => resolve(socket)); socket.once("connect_error", reject); });
}
it("fails closed on invalid deployment configuration and missing hosted admission controls", () => {
  for (const env of [{ PORT: "NaN" }, { PORT: "70000" }, { DEPLOYMENT_MODE: "other" }, { DEPLOYMENT_MODE: "hosted" }, { DEPLOYMENT_MODE: "hosted", PUBLIC_ORIGIN: "http://demo.test" }, { DEPLOYMENT_MODE: "hosted", PUBLIC_ORIGIN: hosted.publicOrigin, REGISTRATION_MODE: "open" }, { REGISTRATION_MODE: "invite", REGISTRATION_CODE: "short" }]) {
    expect(() => loadEnv({ env })).toThrow();
  }
  expect(loadEnv({ env: { DEPLOYMENT_MODE: "hosted", PUBLIC_ORIGIN: hosted.publicOrigin, REGISTRATION_CODE: hosted.registrationCode, DB_PATH: "/data/demo.sqlite" } })).toMatchObject({ registrationMode: "invite", port: 4000, trustProxy: false });
});
it("requires HTTPS for hosted content, preserves HTTP health probes and serves security headers", async () => {
  const base = await start(hosted);
  expect((await fetch(`${base}/api/health`)).status).toBe(200);
  expect((await fetch(`${base}/api/channels`)).status).toBe(426);
  const healthy = await fetch(`${base}/api/health`, { headers });
  expect(await healthy.json()).toMatchObject({ status: "ok", database: "ready", deploymentMode: "hosted", registrationMode: "invite" });
  expect(healthy.headers.get("strict-transport-security")).toBe("max-age=31536000");
  expect(healthy.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
  expect(healthy.headers.get("x-content-type-options")).toBe("nosniff");
});
it("rejects hostile HTTP and WebSocket origins while allowing the configured judge origin", async () => {
  const base = await start(hosted);
  expect((await register(base, { ...headers, origin: "https://attacker.test" })).status).toBe(403);
  const response = await register(base); expect(response.status).toBe(201);
  expect(response.headers.get("access-control-allow-origin")).toBe(hosted.publicOrigin);
  const { token } = await response.json() as { token: string };
  const stats = await (await fetch(`${base}/api/stats`, { headers: { ...headers, authorization: `Bearer ${token}` } })).json() as { localServer: unknown };
  expect(stats.localServer).toEqual({ host: "demo.example.test", port: 443, protocol: "https" });
  await expect(connect(base, token, "https://attacker.test")).rejects.toThrow();
  expect((await connect(base, token, hosted.publicOrigin)).connected).toBe(true);
});
it("does not trust spoofed forwarded TLS or IP headers when proxy trust is off", async () => {
  const base = await start({ ...hosted, trustProxy: false });
  expect((await register(base)).status).toBe(426);
  const health = await fetch(`${base}/api/health`, { headers });
  expect(health.headers.get("strict-transport-security")).toBeNull();
});
it("gates registrations without exposing the invitation and honors device caps", async () => {
  const base = await start({ ...hosted, maxDevices: 1 });
  expect((await register(base, headers, "incorrect")).status).toBe(403);
  expect((await register(base)).status).toBe(201);
  expect((await register(base)).status).toBe(503);
  const health = await (await fetch(`${base}/api/health`)).text();
  expect(health).not.toContain(hosted.registrationCode);
});
it("supports closed registration without breaking health", async () => {
  const base = await start({ registrationMode: "closed" });
  expect((await register(base, { "content-type": "application/json" })).status).toBe(403);
  expect((await fetch(`${base}/api/health`)).status).toBe(200);
});
it("rejects oversized and malformed bodies without echoing sensitive input", async () => {
  const base = await start();
  const malformed = await fetch(`${base}/api/register`, { method: "POST", headers: { "content-type": "application/json" }, body: '{"token":"private-material"' });
  expect(malformed.status).toBe(400); expect(await malformed.text()).not.toContain("private-material");
  const huge = await fetch(`${base}/api/register`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: "x".repeat(9000) }) });
  expect(huge.status).toBe(413);
});
it("enforces message capacity atomically while preserving duplicate recovery and history", async () => {
  const base = await start({ maxMessages: 1 });
  const registration = await register(base, { "content-type": "application/json" });
  const { token } = await registration.json() as { token: string };
  const socket = await connect(base, token, base);
  const payload = { id: uniqueId(), streamId: "channel:general", kind: "channel", content: "durable", severity: "info", clientTimestamp: new Date().toISOString() };
  expect(await emitAck(socket, "message:submit", payload)).toMatchObject({ status: "sent", sequenceNumber: 1 });
  expect(await emitAck(socket, "message:submit", { ...payload, id: uniqueId() })).toMatchObject({ error: { code: "CAPACITY_REACHED" } });
  expect(await emitAck(socket, "message:submit", payload)).toMatchObject({ duplicate: true, sequenceNumber: 1 });
  expect(server!.db.stats().messages).toBe(1);
});
it("rejects excess active sockets without dropping the accepted device", async () => {
  const base = await start({ maxConnections: 1 });
  const response = await register(base, { "content-type": "application/json" });
  const { token } = await response.json() as { token: string };
  const first = await connect(base, token, base);
  await expect(connect(base, token, base)).rejects.toThrow();
  expect(first.connected).toBe(true);
});

it("limits API floods despite spoofed forwarded IPs and keeps health probes available", async () => {
  const base = await start();
  for (let n = 0; n < 600; n++) {
    const response = await fetch(`${base}/api/unknown`, { headers: { "x-forwarded-for": `203.0.113.${n % 250 + 1}` } });
    expect(response.status).toBe(404);
    await response.text();
  }
  const rejected = await fetch(`${base}/api/unknown`, { headers: { "x-forwarded-for": "198.51.100.1" } });
  expect(rejected.status).toBe(429);
  expect(Number(rejected.headers.get("retry-after"))).toBeGreaterThan(0);
  expect((await fetch(`${base}/api/health`)).status).toBe(200);
}, 20000);

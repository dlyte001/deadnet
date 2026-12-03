/** Free hosting resets are tested only against a disposable SQLite directory. */
import { afterEach, expect, it } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { io, type Socket } from "socket.io-client";
import { loadEnv } from "../env.js";
import { networkPolicy } from "../security.js";
import { createDeadnetServer, type DeadnetServer } from "../server.js";
import { emitAck, uniqueId } from "./helpers.js";
let server: DeadnetServer | undefined;
let root: string | undefined;
const sockets: Socket[] = [];
afterEach(async () => {
  sockets.forEach(socket => socket.disconnect()); sockets.length = 0;
  await server?.close(); server = undefined;
  if (root) await rm(root, { recursive: true, force: true }); root = undefined;
});
const origin = "https://demo.example.test";
const code = "test-only-invitation-not-a-deployed-secret";
const headers = { "content-type": "application/json", "x-forwarded-proto": "https", origin };
it("keeps LAN durable by default and identifies hosted file storage as ephemeral", () => {
  expect(loadEnv({ env: {} })).toMatchObject({ deploymentMode: "lan", storageMode: "persistent", dbPath: "./data/deadnet.sqlite" });
  expect(loadEnv({ env: { DEPLOYMENT_MODE: "hosted", PUBLIC_ORIGIN: origin, REGISTRATION_CODE: code } })).toMatchObject({ storageMode: "ephemeral", dbPath: "/tmp/deadnet-demo/deadnet.sqlite" });
  for (const env of [{ STORAGE_MODE: "invalid" }, { STORAGE_MODE: "ephemeral" }, { DEPLOYMENT_MODE: "hosted", PUBLIC_ORIGIN: origin, REGISTRATION_CODE: code, STORAGE_MODE: "persistent" }]) expect(() => loadEnv({ env })).toThrow();
});
it("trusts bounded private ingress, rejects arbitrary forwarded TLS and ignores spoofed leftmost IPs", () => {
  const policy = networkPolicy({ trustedProxies: ["10.0.0.0/8"] }, true, true);
  const request = (remoteAddress: string, proto = "https") => ({ socket: { remoteAddress }, headers: { "x-forwarded-proto": proto, "x-forwarded-for": "192.0.2.77, 198.51.100.22" } }) as unknown as IncomingMessage;
  expect(policy.secure(request("10.20.30.40"))).toBe(true);
  expect(policy.secure(request("198.51.100.30"))).toBe(false);
  expect(policy.secure(request("127.0.0.1"))).toBe(false);
  expect(policy.secure(request("10.20.30.40", "https, http"))).toBe(false);
  expect(policy.secure(request("10.20.30.40", "http"))).toBe(false);
  expect(policy.clientIp(request("10.20.30.40"))).toBe("198.51.100.22");
  expect(policy.clientIp(request("198.51.100.30"))).toBe("198.51.100.30");
});
async function start(dbPath: string, hosted = true) {
  server = createDeadnetServer({ host: "127.0.0.1", port: 0, dbPath, staticDir: "/nonexistent", deploymentMode: hosted ? "hosted" : "lan", storageMode: hosted ? "ephemeral" : "persistent", trustProxy: true, trustedProxies: ["loopback"], publicOrigin: origin, registrationMode: "invite", registrationCode: code });
  await new Promise<void>(resolve => server!.httpServer.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.httpServer.address() as AddressInfo).port}`;
}
async function register(base: string, invitation = code) {
  return fetch(`${base}/api/register`, { method: "POST", headers, body: JSON.stringify({ username: "FictionalJudge", registrationCode: invitation }) });
}
async function connect(base: string, token: string) {
  const socket = io(base, { transports: ["websocket"], reconnection: false, auth: { token }, extraHeaders: headers }); sockets.push(socket);
  return new Promise<Socket>((resolve, reject) => { socket.once("connect", () => resolve(socket)); socket.once("connect_error", reject); });
}
it("rejects stale tokens after a real hosted SQLite reset, still requires an invitation, and sends with the new identity", async () => {
  root = await mkdtemp(join(tmpdir(), "deadnet-reset-test-"));
  const path = join(root, "demo.sqlite");
  let base = await start(path);
  const old = await (await register(base)).json() as { token: string; deviceId: string };
  const before = await connect(base, old.token);
  expect(await emitAck(before, "message:submit", { id: uniqueId(), streamId: "channel:general", kind: "channel", content: "before reset", severity: "info", clientTimestamp: new Date().toISOString() })).toMatchObject({ sequenceNumber: 1 });
  before.disconnect(); await server!.close(); server = undefined;
  await rm(path); // Closed test DB only; WAL is checkpointed by close.
  base = await start(path);
  expect(server!.db.stats().messages).toBe(0);
  await expect(connect(base, old.token)).rejects.toMatchObject({ message: "AUTH_INVALID", data: { hostedIdentityRejected: true } });
  expect((await register(base, "wrong-invitation")).status).toBe(403);
  const fresh = await (await register(base)).json() as { token: string; deviceId: string };
  expect(fresh.deviceId).not.toBe(old.deviceId);
  const socket = await connect(base, fresh.token);
  expect(await emitAck(socket, "message:submit", { id: uniqueId(), streamId: "channel:general", kind: "channel", content: "after reset", severity: "info", clientTimestamp: new Date().toISOString() })).toMatchObject({ status: "sent", sequenceNumber: 1 });
  expect(await (await fetch(`${base}/api/health`)).json()).toMatchObject({ storageMode: "ephemeral", registrationMode: "invite" });
});
it("retains LAN file identities and messages through a server restart", async () => {
  root = await mkdtemp(join(tmpdir(), "deadnet-lan-restart-test-"));
  const path = join(root, "lan.sqlite");
  let base = await start(path, false);
  const identity = await (await register(base)).json() as { token: string };
  const socket = await connect(base, identity.token);
  await emitAck(socket, "message:submit", { id: uniqueId(), streamId: "channel:general", kind: "channel", content: "durable LAN", severity: "info", clientTimestamp: new Date().toISOString() });
  socket.disconnect(); await server!.close(); server = undefined;
  base = await start(path, false);
  expect((await connect(base, identity.token)).connected).toBe(true);
  expect(server!.db.stats().messages).toBe(1);
  expect(await (await fetch(`${base}/api/health`)).json()).toMatchObject({ storageMode: "persistent" });
});

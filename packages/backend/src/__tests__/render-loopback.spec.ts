/** Runtime-supported Render correction: preserve 10/8, add only observed 127.0.0.1. */
import { afterEach, expect, it } from "vitest";
import type { IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { io, type Socket } from "socket.io-client";
import { loadEnv } from "../env.js";
import { networkPolicy } from "../security.js";
import { createDeadnetServer, type DeadnetServer } from "../server.js";
const origin = "https://demo.example.test";
const invitation = "test-only-loopback-invitation-not-live";
const config = () => loadEnv({ env: { DEPLOYMENT_MODE: "hosted", PUBLIC_ORIGIN: origin, REGISTRATION_CODE: invitation, TRUST_PROXY: "true", TRUSTED_PROXIES: "10.0.0.0/8,127.0.0.1/32" } });
const request = (peer: string, proto?: string | string[]) => ({ socket: { remoteAddress: peer }, headers: { "x-forwarded-proto": proto, "x-forwarded-for": "192.0.2.99, 203.0.113.22" } }) as unknown as IncomingMessage;
it("parses the exact Render CSV and accepts both observed proxy paths, including mapped IPv4", () => {
  const env = config(); expect(env.trustedProxies).toEqual(["10.0.0.0/8", "127.0.0.1/32"]);
  const policy = networkPolicy(env, true, env.trustProxy);
  for (const peer of ["10.216.27.161", "10.216.28.162", "127.0.0.1", "::ffff:127.0.0.1"]) expect(policy.secure(request(peer, "https"))).toBe(true);
  expect(policy.clientIp(request("127.0.0.1", "https"))).toBe("203.0.113.22");
});
it("rejects missing/ambiguous protocols and neighboring or arbitrary peers despite spoofed headers", () => {
  const env = config(); const policy = networkPolicy(env, true, true);
  for (const proto of [undefined, "http", "https, http", "http, https", ["https", "http"]]) expect(policy.secure(request("127.0.0.1", proto))).toBe(false);
  for (const peer of ["127.0.0.2", "::1", "172.17.0.1", "192.168.1.1", "203.0.113.22", "2001:db8::1"]) expect(policy.secure(request(peer, "https"))).toBe(false);
  expect(networkPolicy(env, true, false).secure(request("127.0.0.1", "https"))).toBe(false);
  expect(policy.originAllowed(request("127.0.0.1", "https"), "https://attacker.test")).toBe(false);
});
it("retires temporary production logging even when a stale dashboard flag remains enabled", () => {
  expect(loadEnv({ env: { NODE_ENV: "production", PROXY_DIAGNOSTICS: "true" } }).proxyDiagnostics).toBe(false);
  expect(loadEnv({ env: { NODE_ENV: "production", PROXY_DIAGNOSTICS: "false" } }).proxyDiagnostics).toBe(false);
  expect(loadEnv({ env: { PROXY_DIAGNOSTICS: "true" } }).proxyDiagnostics).toBe(true);
});
let server: DeadnetServer | undefined;
const sockets: Socket[] = [];
afterEach(async () => { sockets.forEach(socket => socket.disconnect()); sockets.length = 0; await server?.close(); server = undefined; });
function connect(base: string, token: string, headers: Record<string, string>) {
  const socket = io(base, { transports: ["websocket"], reconnection: false, auth: { token }, extraHeaders: headers }); sockets.push(socket);
  return new Promise<Socket>((resolve, reject) => { socket.once("connect", () => resolve(socket)); socket.once("connect_error", reject); });
}
it("enforces the parsed Render policy on HTTP and Socket.IO while retaining invitations, tokens and Origins", async () => {
  server = createDeadnetServer({ ...config(), host: "127.0.0.1", port: 0, dbPath: ":memory:", staticDir: "/nonexistent" });
  await new Promise<void>(resolve => server!.httpServer.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.httpServer.address() as AddressInfo).port}`;
  const headers = { origin, "x-forwarded-proto": "https", "content-type": "application/json" };
  const register = (registrationCode?: string) => fetch(`${base}/api/register`, { method: "POST", headers, body: JSON.stringify({ username: "LoopbackJudge", registrationCode }) });
  expect((await register()).status).toBe(403);
  const registration = await register(invitation); expect(registration.status).toBe(201);
  const { token } = await registration.json() as { token: string };
  const stats = await fetch(`${base}/api/stats`, { headers: { ...headers, authorization: `Bearer ${token}` } });
  expect(stats.status).toBe(200); expect(stats.headers.get("strict-transport-security")).toBe("max-age=31536000");
  expect((await connect(base, token, headers)).connected).toBe(true);
  await expect(connect(base, "invalid-token", headers)).rejects.toMatchObject({ message: "AUTH_INVALID" });
  await expect(connect(base, token, { ...headers, origin: "https://attacker.test" })).rejects.toThrow();
  expect((await fetch(`${base}/api/stats`, { headers: { ...headers, origin: "https://attacker.test" } })).status).toBe(403);
  for (const forwarded of [{ origin }, { ...headers, "x-forwarded-proto": "http" }, { ...headers, "x-forwarded-proto": "http, https" }]) {
    expect((await fetch(`${base}/api/stats`, { headers: forwarded })).status).toBe(426);
    await expect(connect(base, token, forwarded)).rejects.toThrow();
  }
  expect((await fetch(`${base}/api/health`)).status).toBe(200);
});

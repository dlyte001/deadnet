/** Narrow address trust and sanitized diagnostics shared by HTTP and Engine.IO. */
import { afterEach, expect, it, vi } from "vitest";
import type { IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { io, type Socket } from "socket.io-client";
import { networkPolicy } from "../security.js";
import { loadEnv } from "../env.js";
import { createDeadnetServer, type DeadnetServer } from "../server.js";
const origin = "https://deadnet.example.test";
const invitation = "test-invitation-not-a-deployed-secret";
const request = (peer: string, proto: string | string[] = "https") => ({ socket: { remoteAddress: peer }, headers: { "x-forwarded-proto": proto, "x-forwarded-for": "192.0.2.99, 203.0.113.44", authorization: "Bearer do-not-log", cookie: "do-not-log" }, url: "/secret?token=do-not-log" }) as unknown as IncomingMessage;
it("accepts a specifically configured internal peer and mapped IPv4 without trusting adjacent private peers", () => {
  // Synthetic fixture address, not a claim about the actual Render peer.
  const policy = networkPolicy({ trustedProxies: ["172.17.0.1/32"] }, true, true);
  expect(policy.secure(request("172.17.0.1"))).toBe(true);
  expect(policy.secure(request("::ffff:172.17.0.1"))).toBe(true);
  for (const peer of ["172.17.0.2", "10.1.2.3", "192.168.1.1", "127.0.0.1", "203.0.113.3", "2001:db8::1"]) {
    expect(policy.secure(request(peer))).toBe(false);
    expect(policy.clientIp(request(peer))).toBe(peer);
  }
  expect(policy.clientIp(request("172.17.0.1"))).toBe("203.0.113.44");
});
it("rejects spoofed and ambiguous forwarded schemes even from a configured peer", () => {
  const policy = networkPolicy({ trustedProxies: ["172.17.0.1/32"], publicOrigin: origin }, true, true);
  for (const proto of ["http", "https, http", "http, https", "HTTPS", "", ["https", "http"]]) expect(policy.secure(request("172.17.0.1", proto))).toBe(false);
  const missing = request("172.17.0.1"); delete missing.headers["x-forwarded-proto"];
  expect(policy.secure(missing)).toBe(false);
  expect(networkPolicy({ trustedProxies: ["172.17.0.1/32"] }, true, false).secure(request("172.17.0.1"))).toBe(false);
  expect(policy.originAllowed(request("172.17.0.1"), "https://attacker.test")).toBe(false);
  expect(policy.originAllowed(request("172.17.0.1"), origin)).toBe(true);
});
it("refuses IPv4/IPv6 all-address proxy allowlists", () => {
  for (const cidr of ["0.0.0.0/0", "::/0", "0.0.0.0/00"]) expect(() => networkPolicy({ trustedProxies: [cidr] }, true, true)).toThrow("All-address proxy trust");
});
it("sanitizes and bounds opt-in diagnostics across HTTP and socket decisions", () => {
  const log = vi.spyOn(console, "info").mockImplementation(() => {});
  const policy = networkPolicy({ trustedProxies: ["10.0.0.0/8"], proxyDiagnostics: true }, true, true);
  policy.diagnose(request("172.17.0.1"), "http"); policy.diagnose(request("172.17.0.1"), "http");
  policy.diagnose(request("10.1.2.3", "bad-protocol-do-not-log"), "socket");
  expect(log).toHaveBeenCalledTimes(2);
  expect(JSON.parse(log.mock.calls[0]![0] as string)).toEqual({ event: "deadnet:proxy", surface: "http", peer: "172.17.0.1", forwardedProtocol: "https", trustedProxy: false, secure: false });
  expect(JSON.parse(log.mock.calls[1]![0] as string)).toMatchObject({ surface: "socket", forwardedProtocol: "invalid", secure: false });
  expect(JSON.stringify(log.mock.calls)).not.toMatch(/do-not-log|secret|192\.0\.2\.99|203\.0\.113\.44/);
  for (let n = 1; n < 40; n++) policy.diagnose(request(`10.1.2.${n}`), "http");
  expect(log).toHaveBeenCalledTimes(20);
});
it("keeps diagnostics disabled by default and in LAN mode and validates the environment flag", () => {
  const log = vi.spyOn(console, "info").mockImplementation(() => {});
  networkPolicy({}, true, true).diagnose(request("127.0.0.1"), "http");
  networkPolicy({ proxyDiagnostics: true }, false, true).diagnose(request("127.0.0.1"), "socket");
  expect(log).not.toHaveBeenCalled();
  expect(loadEnv({ env: {} }).proxyDiagnostics).toBe(false);
  expect(loadEnv({ env: { PROXY_DIAGNOSTICS: "true" } }).proxyDiagnostics).toBe(true);
  expect(() => loadEnv({ env: { PROXY_DIAGNOSTICS: "yes" } })).toThrow();
});
let server: DeadnetServer | undefined;
const sockets: Socket[] = [];
afterEach(async () => { sockets.forEach(socket => socket.disconnect()); sockets.length = 0; await server?.close(); server = undefined; vi.restoreAllMocks(); });
async function start() {
  // Controlled local fixture; the Render allowlist is deliberately unchanged.
  server = createDeadnetServer({ host: "127.0.0.1", port: 0, dbPath: ":memory:", staticDir: "/nonexistent", deploymentMode: "hosted", storageMode: "ephemeral", trustProxy: true, trustedProxies: ["loopback"], proxyDiagnostics: true, publicOrigin: origin, registrationMode: "invite", registrationCode: invitation });
  await new Promise<void>(resolve => server!.httpServer.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.httpServer.address() as AddressInfo).port}`;
}
const headers = { "content-type": "application/json", origin, "x-forwarded-proto": "https" };
function connect(base: string, token: string, extra = {}) {
  const socket = io(base, { transports: ["websocket"], reconnection: false, auth: { token }, extraHeaders: { ...headers, ...extra } }); sockets.push(socket);
  return new Promise<Socket>((resolve, reject) => { socket.once("connect", () => resolve(socket)); socket.once("connect_error", reject); });
}
it("uses the same policy and diagnostics for actual HTTP and WebSocket requests without bypassing admission", async () => {
  const log = vi.spyOn(console, "info").mockImplementation(() => {});
  const base = await start();
  const post = (registrationCode?: string) => fetch(`${base}/api/register`, { method: "POST", headers, body: JSON.stringify({ username: "ProxyJudge", registrationCode }) });
  expect((await post()).status).toBe(403);
  const response = await post(invitation); expect(response.status).toBe(201);
  const { token } = await response.json() as { token: string };
  expect(response.headers.get("strict-transport-security")).toBe("max-age=31536000");
  expect((await connect(base, token)).connected).toBe(true);
  await expect(connect(base, "invalid-token")).rejects.toMatchObject({ message: "AUTH_INVALID" });
  await expect(connect(base, token, { origin: "https://attacker.test" })).rejects.toThrow();
  for (const proto of ["http", "http, https", "https, http"]) {
    expect((await fetch(`${base}/api/stats`, { headers: { ...headers, "x-forwarded-proto": proto } })).status).toBe(426);
    await expect(connect(base, token, { "x-forwarded-proto": proto })).rejects.toThrow();
  }
  expect((await fetch(`${base}/api/stats`, { headers: { ...headers, origin: "https://attacker.test" } })).status).toBe(403);
  expect((await fetch(`${base}/api/health`)).status).toBe(200);
  const decisions = log.mock.calls.map(call => JSON.parse(call[0] as string) as { surface: string });
  expect(decisions.some(item => item.surface === "http")).toBe(true);
  expect(decisions.some(item => item.surface === "socket")).toBe(true);
  expect(JSON.stringify(log.mock.calls)).not.toContain(token);
  expect(JSON.stringify(log.mock.calls)).not.toContain(invitation);
});
it("preserves rate buckets despite injected leftmost forwarded IPs", async () => {
  vi.spyOn(console, "info").mockImplementation(() => {});
  const base = await start();
  for (let n = 0; n < 600; n++) {
    const response = await fetch(`${base}/api/unknown`, { headers: { ...headers, "x-forwarded-for": `192.0.2.${n % 250 + 1}, 203.0.113.44` } });
    expect(response.status).toBe(404); await response.text();
  }
  expect((await fetch(`${base}/api/unknown`, { headers: { ...headers, "x-forwarded-for": "192.0.2.251, 203.0.113.44" } })).status).toBe(429);
  expect((await fetch(`${base}/api/health`)).status).toBe(200);
}, 20000);

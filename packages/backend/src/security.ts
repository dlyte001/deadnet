/** Small, explicit deployment boundary shared by HTTP and Engine.IO. */
import { createHash, timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { isIP } from "node:net";
import proxyaddr from "proxy-addr";

export interface SecurityConfig {
  storageMode?: "persistent" | "ephemeral";
  publicOrigin?: string;
  allowedOrigins?: string[];
  trustedProxies?: string[];
  proxyDiagnostics?: boolean;
  registrationMode?: "open" | "invite" | "closed";
  registrationCode?: string;
  maxDevices?: number;
  maxChannels?: number;
  maxMessages?: number;
  maxDbBytes?: number;
  maxConnections?: number;
}

export function networkPolicy(config: SecurityConfig, hosted: boolean, trustProxy: boolean) {
  // true means loopback only unless explicit proxy addresses/CIDRs are supplied.
  const proxies = config.trustedProxies ?? ["loopback"];
  if (proxies.some(address => /\/0+$/.test(address.trim()))) throw new Error("All-address proxy trust is forbidden; configure controlled proxy addresses");
  const trust = proxyaddr.compile(trustProxy ? proxies : []);
  const clientIp = (req: IncomingMessage) => proxyaddr(req, trust);
  const secure = (req: IncomingMessage) => Boolean((req.socket as { encrypted?: boolean }).encrypted) ||
    (trust(req.socket.remoteAddress ?? "", 0) && req.headers["x-forwarded-proto"] === "https");
  // Opt-in deployment diagnostics: no URLs, queries, XFF chains, auth, cookies or bodies.
  // Log at most 20 distinct decisions per process, avoiding health-poll log floods.
  const observed = new Set<string>();
  const diagnose = (req: IncomingMessage, surface: "http" | "socket") => {
    if (!hosted || !config.proxyDiagnostics || observed.size >= 20) return;
    const address = req.socket.remoteAddress;
    const peer = address && isIP(address) ? address : "missing-or-invalid";
    const value = req.headers["x-forwarded-proto"];
    const forwardedProtocol = value === "https" || value === "http" ? value : value === undefined ? "missing" : Array.isArray(value) || value.includes(",") ? "multiple" : "invalid";
    const decision = { event: "deadnet:proxy", surface, peer, forwardedProtocol, trustedProxy: peer !== "missing-or-invalid" && trust(peer, 0), secure: secure(req) };
    const serialized = JSON.stringify(decision);
    if (!observed.has(serialized)) { observed.add(serialized); console.info(serialized); }
  };
  const originAllowed = (req: IncomingMessage, origin: string | undefined) => {
    if (!origin) return true; // CLI and health checks still require auth on protected endpoints.
    if (config.allowedOrigins?.includes(origin) || config.publicOrigin === origin) return true;
    if (hosted) return false;
    return origin === `http://${req.headers.host}` || origin === `https://${req.headers.host}`;
  };
  return { trust, clientIp, secure, diagnose, originAllowed, hosted, corsOrigins: [config.publicOrigin, ...(config.allowedOrigins ?? [])].filter((value): value is string => Boolean(value)) };
}

export function matchesCode(value: unknown, expected: string | undefined): boolean {
  if (typeof value !== "string" || !expected) return false;
  const digest = (text: string) => createHash("sha256").update(text).digest();
  return timingSafeEqual(digest(value), digest(expected));
}

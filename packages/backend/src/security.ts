/** Small, explicit deployment boundary shared by HTTP and Engine.IO. */
import { createHash, timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";
import proxyaddr from "proxy-addr";

export interface SecurityConfig {
  storageMode?: "persistent" | "ephemeral";
  publicOrigin?: string;
  allowedOrigins?: string[];
  trustedProxies?: string[];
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
  const trust = proxyaddr.compile(trustProxy ? (config.trustedProxies ?? ["loopback"]) : []);
  const clientIp = (req: IncomingMessage) => proxyaddr(req, trust);
  const secure = (req: IncomingMessage) => Boolean((req.socket as { encrypted?: boolean }).encrypted) ||
    (trust(req.socket.remoteAddress ?? "", 0) && req.headers["x-forwarded-proto"] === "https");
  const originAllowed = (req: IncomingMessage, origin: string | undefined) => {
    if (!origin) return true; // CLI and health checks still require auth on protected endpoints.
    if (config.allowedOrigins?.includes(origin) || config.publicOrigin === origin) return true;
    if (hosted) return false;
    return origin === `http://${req.headers.host}` || origin === `https://${req.headers.host}`;
  };
  return { trust, clientIp, secure, originAllowed, hosted, corsOrigins: [config.publicOrigin, ...(config.allowedOrigins ?? [])].filter((value): value is string => Boolean(value)) };
}

export function matchesCode(value: unknown, expected: string | undefined): boolean {
  if (typeof value !== "string" || !expected) return false;
  const digest = (text: string) => createHash("sha256").update(text).digest();
  return timingSafeEqual(digest(value), digest(expected));
}

import "dotenv/config";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { SecurityConfig } from "./security.js";
const __dirname = dirname(fileURLToPath(import.meta.url));
export interface Env extends SecurityConfig {
  host: string;
  port: number;
  dbPath: string;
  deploymentMode: "lan" | "hosted";
  staticDir: string;
  trustProxy: boolean;
}
export function loadEnv(process_: Pick<NodeJS.Process, "env"> = process): Env {
  const env = process_.env;
  const integer = (key: string, fallback: number, max = Number.MAX_SAFE_INTEGER) => {
    const value = Number(env[key] ?? fallback);
    if (!Number.isSafeInteger(value) || value <= 0 || value > max) throw new Error(`Invalid ${key}`);
    return value;
  };
  const mode = env.DEPLOYMENT_MODE ?? "lan";
  if (!["lan", "hosted"].includes(mode)) throw new Error("Invalid DEPLOYMENT_MODE");
  if (env.TRUST_PROXY && !["true", "false"].includes(env.TRUST_PROXY)) throw new Error("Invalid TRUST_PROXY");
  if (env.PROXY_DIAGNOSTICS && !["true", "false"].includes(env.PROXY_DIAGNOSTICS)) throw new Error("Invalid PROXY_DIAGNOSTICS");
  const origin = (value: string) => {
    const url = new URL(value);
    if (url.origin !== value || !["http:", "https:"].includes(url.protocol) || (mode === "hosted" && url.protocol !== "https:")) throw new Error("Origins must be exact HTTP(S) origins; hosted origins require HTTPS");
    return url.origin;
  };
  const publicOrigin = env.PUBLIC_ORIGIN ? origin(env.PUBLIC_ORIGIN) : undefined;
  if (mode === "hosted" && !publicOrigin) throw new Error("PUBLIC_ORIGIN is required in hosted mode");
  const registrationMode = env.REGISTRATION_MODE ?? (mode === "hosted" ? "invite" : "open");
  if (!["open", "invite", "closed"].includes(registrationMode)) throw new Error("Invalid REGISTRATION_MODE");
  if (mode === "hosted" && registrationMode === "open") throw new Error("Hosted registration requires invite or closed mode");
  if (registrationMode === "invite" && (env.REGISTRATION_CODE?.length ?? 0) < 16) throw new Error("REGISTRATION_CODE requires at least 16 characters in invite mode");
  const storageMode = env.STORAGE_MODE ?? (mode === "hosted" ? "ephemeral" : "persistent");
  if (!["persistent", "ephemeral"].includes(storageMode) || (mode === "lan" && storageMode !== "persistent")) throw new Error("Invalid STORAGE_MODE; LAN requires persistent storage");
  if (mode === "hosted" && env.DB_PATH === ":memory:") throw new Error("Hosted DB_PATH must be a SQLite file");
  if (mode === "hosted" && storageMode === "persistent" && !env.DB_PATH) throw new Error("Persistent hosted storage requires an explicit DB_PATH on durable storage");
  return {
    host: env.HOST ?? "127.0.0.1", port: integer("PORT", 4000, 65535),
    dbPath: env.DB_PATH ?? (mode === "hosted" ? "/tmp/deadnet-demo/deadnet.sqlite" : "./data/deadnet.sqlite"),
    storageMode: storageMode as "persistent" | "ephemeral",
    deploymentMode: mode as "lan" | "hosted",
    staticDir: env.STATIC_DIR ? resolve(env.STATIC_DIR) : join(__dirname, "..", "..", "frontend", "dist"),
    trustProxy: env.TRUST_PROXY === "true",
    // The temporary investigation is closed: never log proxy diagnostics in production.
    // Explicit factory/non-production diagnostics remain available to regression fixtures.
    proxyDiagnostics: env.NODE_ENV !== "production" && env.PROXY_DIAGNOSTICS === "true",
    trustedProxies: env.TRUSTED_PROXIES?.split(",").map(x => x.trim()).filter(Boolean),
    publicOrigin, allowedOrigins: env.ALLOWED_ORIGINS?.split(",").map(x => origin(x.trim())),
    registrationMode: registrationMode as "open" | "invite" | "closed", registrationCode: env.REGISTRATION_CODE,
    maxDevices: integer("MAX_DEVICES", 200), maxChannels: integer("MAX_CHANNELS", 100),
    maxMessages: integer("MAX_MESSAGES", 20000), maxDbBytes: integer("MAX_DB_BYTES", 268435456),
    maxConnections: integer("MAX_CONNECTIONS", 100),
  };
}

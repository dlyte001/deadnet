import "dotenv/config";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));

export interface Env {
  host: string;
  port: number;
  dbPath: string;
  deploymentMode: "lan" | "hosted";
  staticDir: string;
  trustProxy: boolean;
}

export function loadEnv(process_: NodeJS.Process = process): Env {
  const deploymentMode =
    process_.env.DEPLOYMENT_MODE === "hosted" ? "hosted" : "lan";
  return {
    host: process_.env.HOST ?? "127.0.0.1",
    port: Number(process_.env.PORT ?? 4000),
    dbPath: process_.env.DB_PATH ?? "./data/deadnet.sqlite",
    deploymentMode,
    staticDir: process_.env.STATIC_DIR
      ? resolve(process_.env.STATIC_DIR)
      : join(__dirname, "..", "..", "frontend", "dist"),
    trustProxy: process_.env.TRUST_PROXY === "true",
  };
}

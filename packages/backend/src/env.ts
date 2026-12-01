import "dotenv/config";

export interface Env {
  host: string;
  port: number;
  dbPath: string;
  deploymentMode: "lan" | "hosted";
}

export function loadEnv(process_: NodeJS.Process = process): Env {
  const deploymentMode =
    process_.env.DEPLOYMENT_MODE === "hosted" ? "hosted" : "lan";
  return {
    host: process_.env.HOST ?? "127.0.0.1",
    port: Number(process_.env.PORT ?? 4000),
    dbPath: process_.env.DB_PATH ?? "./data/deadnet.sqlite",
    deploymentMode,
  };
}

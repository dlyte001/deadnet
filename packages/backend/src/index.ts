import { dirname } from "node:path";
import { existsSync, mkdirSync } from "node:fs";
import { loadEnv } from "./env.js";
import { createDeadnetServer } from "./server.js";

const env = loadEnv();
if (env.dbPath !== ":memory:") mkdirSync(dirname(env.dbPath), { recursive: true });

const server = createDeadnetServer({
  host: env.host,
  port: env.port,
  dbPath: env.dbPath,
  deploymentMode: env.deploymentMode,
  staticDir: env.staticDir,
  trustProxy: env.trustProxy,
});

server.httpServer.listen(env.port, env.host, () => {
  console.log(`[deadnet] backend listening on http://${env.host}:${env.port}`);
  console.log(`[deadnet] deployment mode: ${env.deploymentMode}`);
  console.log(`[deadnet] database: ${env.dbPath}`);
  console.log(
    `[deadnet] static frontend: ${env.staticDir} (${existsSync(env.staticDir) ? "serving" : "not built yet"})`,
  );
});

let shuttingDown = false;
function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log("[deadnet] shutting down");
  void server.close().then(() => process.exit(0)).catch(() => process.exit(1));
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

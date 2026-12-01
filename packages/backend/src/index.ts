import { existsSync } from "node:fs";
import { loadEnv } from "./env.js";
import { createDeadnetServer } from "./server.js";

const env = loadEnv();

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

function shutdown() {
  console.log("[deadnet] shutting down");
  server.httpServer.close(() => process.exit(0));
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

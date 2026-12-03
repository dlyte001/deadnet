import { dirname } from "node:path";
import { existsSync, mkdirSync } from "node:fs";
import { loadEnv } from "./env.js";
import { createDeadnetServer } from "./server.js";

process.umask(0o077);
const env = loadEnv();
if (env.dbPath !== ":memory:") mkdirSync(dirname(env.dbPath), { recursive: true, mode: 0o700 });

if ((process.env.NODE_ENV === "production" || env.deploymentMode === "hosted") && !existsSync(`${env.staticDir}/index.html`)) throw new Error("Production frontend missing; run npm run build");

const server = createDeadnetServer({
  ...env,
  host: env.host,
  port: env.port,
  dbPath: env.dbPath,
  deploymentMode: env.deploymentMode,
  staticDir: env.staticDir,
  trustProxy: env.trustProxy,
});

server.httpServer.on("error", () => {
  console.error("[deadnet] startup failed; check bind address, port and storage configuration");
  void server.close().finally(() => process.exit(1));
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
  const deadline = setTimeout(() => process.exit(1), 10000);
  deadline.unref();
  void server.close().then(() => process.exit(0)).catch(() => process.exit(1));
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

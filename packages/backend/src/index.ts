import { createApp } from "./app.js";
import { loadEnv } from "./env.js";

const env = loadEnv();
const app = createApp();

const server = app.listen(env.port, env.host, () => {
  console.log(`[deadnet] backend listening on http://${env.host}:${env.port}`);
  console.log(`[deadnet] deployment mode: ${env.deploymentMode}`);
});

function shutdown() {
  console.log("[deadnet] shutting down");
  server.close(() => process.exit(0));
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

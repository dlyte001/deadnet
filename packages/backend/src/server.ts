/**
 * DEADNET server factory: one process hosting REST, Socket.IO and the
 * production frontend (Requirements 15.1, 15.2).
 */
import { networkPolicy, type SecurityConfig } from "./security.js";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import express, { type Express, type NextFunction, type Request, type Response } from "express";
import type { Server as HttpServer } from "node:http";
import { createServer } from "node:http";
import { Authenticator } from "./auth.js";
import { DeadnetDatabase } from "./db/database.js";
import { createApiRouter, type RequestScope } from "./http/routes.js";
import { RateLimiter, type RateLimiterOptions } from "./limiter.js";
import { PresenceTracker } from "./presence.js";
import { createSocketServer } from "./socket/setup.js";

export interface ServerEnv extends SecurityConfig {
  host: string;
  port: number;
  dbPath: string;
  deploymentMode: "lan" | "hosted";
  /** Directory containing the built frontend (single-origin production). */
  staticDir: string;
  /** Trust X-Forwarded-For (set when behind a reverse proxy). */
  trustProxy: boolean;
  /** Optional rate-limiter overrides (tests). */
  rateLimiterOptions?: RateLimiterOptions;
}

export interface DeadnetServer {
  app: Express;
  httpServer: HttpServer;
  db: DeadnetDatabase;
  close(): Promise<void>;
}

export function createDeadnetServer(env: ServerEnv): DeadnetServer {
  const db = new DeadnetDatabase(env.dbPath, { maxMessages: env.maxMessages ?? 20000, maxDbBytes: env.maxDbBytes ?? 268435456 });
  const policy = networkPolicy(env, env.deploymentMode === "hosted", env.trustProxy);
  const auth = new Authenticator(db);
  const limiter = new RateLimiter(env.rateLimiterOptions);
  const presence = new PresenceTracker();
  const app = express();
  const startedAt = Date.now();

  app.disable("x-powered-by");
  app.set("trust proxy", policy.trust);
  app.use((req, res, next) => {
    policy.diagnose(req, "http");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    const connections = ["'self'", ...[env.publicOrigin, ...(env.allowedOrigins ?? [])].filter(Boolean).flatMap(origin => [origin!, origin!.replace(/^http/, "ws")])];
    res.setHeader("Content-Security-Policy", `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src ${connections.join(" ")}; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`);
    if (policy.hosted && policy.secure(req)) res.setHeader("Strict-Transport-Security", "max-age=31536000");
    // Local health probes may use HTTP. All other hosted traffic must pass trusted TLS termination.
    if (policy.hosted && req.path !== "/api/health" && !policy.secure(req)) {
      res.status(426).json({ error: { code: "HTTPS_REQUIRED", message: "Use the public HTTPS demonstration address" } }); return;
    }
    next();
  });
  app.use("/api", (req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    if (!policy.originAllowed(req, req.headers.origin)) {
      res.status(403).json({ error: { code: "ORIGIN_DENIED", message: "Origin is not allowed" } }); return;
    }
    if (req.headers.origin) { res.setHeader("Access-Control-Allow-Origin", req.headers.origin); res.vary("Origin"); }
    res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    if (req.path !== "/health") {
      const rate = limiter.check("http", policy.clientIp(req));
      if (!rate.allowed) { res.setHeader("Retry-After", String(Math.ceil(rate.retryAfterMs / 1000))); res.status(429).json({ error: { code: "RATE_LIMITED", message: "Too many requests; try again shortly" } }); return; }
    }
    if (req.method === "OPTIONS") { res.sendStatus(204); return; }
    next();
  });
  app.use(express.json({ limit: "8kb" }));

  const scope: RequestScope = {
    db,
    auth,
    limiter,
    presence,
    clientIp: policy.clientIp,
    security: env,
    startedAt,
    deploymentMode: env.deploymentMode,
    host: env.host,
    port: env.port,
    membershipChanged: () => {},
    channelCreated: () => {
      /* notified via socket broadcast by the socket layer when wired */
    },
  };

  app.use("/api", createApiRouter(scope));

  /* Production static frontend serving (single origin). */
  const staticRoot = resolve(env.staticDir);
  if (existsSync(staticRoot)) {
    app.use(express.static(staticRoot));
    app.get(/^\/(?!api|socket\.io).*/, (_req: Request, res: Response) => {
      res.sendFile(join(staticRoot, "index.html"));
    });
  }

  /* Uniform error envelope for unknown API routes and errors. */
  app.use("/api", (_req: Request, res: Response) => {
    res.status(404).json({ error: { code: "NOT_FOUND", message: "unknown endpoint" } });
  });

  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    const status = (err as { status?: number }).status;
    const validation = status === 400 || status === 413;
    res.status(validation ? status : 500).json({ error: {
      code: validation ? "VALIDATION_ERROR" : "INTERNAL_ERROR",
      message: status === 413 ? "Request exceeds the 8 KiB limit" : validation ? "Malformed request body" : "Request could not be completed",
    } });
  });

  const httpServer = createServer(app);
  const io = createSocketServer(httpServer, { db, auth, limiter, presence, policy, maxConnections: env.maxConnections ?? 100 });

  const server: DeadnetServer = {
    app,
    httpServer,
    db,
    close: async () => {
      io.close();
      await new Promise<void>((resolveClose) =>
        httpServer.close(() => {
          db.close();
          resolveClose();
        }),
      );
    },
  };

  // Apply REST membership changes to every authenticated tab of the device.
  scope.membershipChanged = (deviceId, channelId, joined) => {
    for (const socketId of presence.socketIds(deviceId)) {
      const socket = io.sockets.sockets.get(socketId);
      if (joined) void socket?.join(`channel:${channelId}`);
      else void socket?.leave(`channel:${channelId}`);
    }
  };

  // Wire channel creation broadcasts through Socket.IO.
  const original = scope.channelCreated;
  scope.channelCreated = (channelId: string, name: string) => {
    original(channelId, name);
    io.to("authenticated").emit("channel:created", { channelId, name });
  };

  return server;
}

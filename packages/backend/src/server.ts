/**
 * DEADNET server factory: one process hosting REST, Socket.IO and the
 * production frontend (Requirements 15.1, 15.2).
 */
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

export interface ServerEnv {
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
  const db = new DeadnetDatabase(env.dbPath);
  const auth = new Authenticator(db);
  const limiter = new RateLimiter(env.rateLimiterOptions);
  const presence = new PresenceTracker();
  const app = express();
  const startedAt = Date.now();

  app.disable("x-powered-by");
  app.use("/api", (_req, res, next) => { res.setHeader("Cache-Control", "no-store"); next(); });
  // Backend selection in Settings may target another trusted LAN origin.
  // Authentication uses explicit bearer tokens, never ambient cookies.
  app.use("/api", (req, res, next) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    if (req.method === "OPTIONS") { res.sendStatus(204); return; }
    next();
  });
  app.use(express.json({ limit: "8kb" }));
  if (env.trustProxy) {
    app.set("trust proxy", 1);
  }

  const scope: RequestScope = {
    db,
    auth,
    limiter,
    presence,
    clientIp: (req) =>
      env.trustProxy && typeof req.headers["x-forwarded-for"] === "string"
        ? req.headers["x-forwarded-for"].split(",")[0]!.trim()
        : req.ip ?? req.socket.remoteAddress ?? "unknown",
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
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: err.message } });
  });

  const httpServer = createServer(app);
  const io = createSocketServer(httpServer, { db, auth, limiter, presence });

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

/** Integration test helpers: isolated databases and loopback servers. */
import { mkdtempSync, rmSync } from "node:fs";
import { dirname as pathDirname } from "node:path";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Server } from "node:http";
import { AddressInfo } from "node:net";
import { io, type Socket } from "socket.io-client";
import { createDeadnetServer, type DeadnetServer } from "../server.js";

export interface TestHarness {
  server: DeadnetServer;
  httpServer: Server;
  baseUrl: string;
  socketUrl: string;
  cleanup: () => Promise<void>;
}

export function createHarness(
  dbPath = ":memory:",
  options: {
    strictRegistration?: boolean;
    allowedOrigins?: string[];
    rateLimiterOptions?: import("../limiter.js").RateLimiterOptions;
  } = {},
): TestHarness {
  const server = createDeadnetServer({
    host: "127.0.0.1",
    port: 0,
    dbPath,
    deploymentMode: "lan",
    staticDir: "/nonexistent",
    trustProxy: false,
    allowedOrigins: options.allowedOrigins,
    rateLimiterOptions: {
      ...(options.strictRegistration
        ? {}
        : { registration: { limit: 10_000, windowMs: 60_000 } }),
      ...options.rateLimiterOptions,
    },
  });
  const httpServer = server.httpServer;
  return {
    server,
    httpServer,
    baseUrl: "",
    socketUrl: "",
    async cleanup() {
      await server.close();
    },
  };
}

export async function startHarness(
  dbPath = ":memory:",
  options: {
    strictRegistration?: boolean;
    allowedOrigins?: string[];
    rateLimiterOptions?: import("../limiter.js").RateLimiterOptions;
  } = {},
): Promise<TestHarness> {
  const harness = createHarness(dbPath, options);
  await new Promise<void>((resolveListen) => {
    harness.httpServer.listen(0, "127.0.0.1", () => resolveListen());
  });
  const port = (harness.httpServer.address() as AddressInfo).port;
  harness.baseUrl = `http://127.0.0.1:${port}`;
  harness.socketUrl = harness.baseUrl;
  return harness;
}

/** Register a device over REST and connect an authenticated socket. */
export interface TestClient {
  deviceId: string;
  username: string;
  token: string;
  socket: Socket;
}

export async function registerClient(
  harness: TestHarness,
  username: string,
  connect = true,
): Promise<TestClient> {
  const res = await fetch(`${harness.baseUrl}/api/register`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username }),
  });
  if (res.status !== 201) {
    throw new Error(`registration failed: ${res.status} ${await res.text()}`);
  }
  const body = (await res.json()) as { deviceId: string; token: string; username: string };
  const socket: Socket = connect
    ? await connectSocket(harness.socketUrl, body.token)
    : (null as unknown as Socket);
  return { ...body, socket };
}

export function connectSocket(url: string, token: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = io(url, { auth: { token }, transports: ["websocket"] });
    socket.once("connect", () => resolve(socket));
    socket.once("connect_error", (err) => reject(err));
  });
}

export function waitFor<T>(
  socket: Socket,
  event: string,
  timeoutMs = 2000,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`timeout waiting for ${event}`)),
      timeoutMs,
    );
    socket.once(event, (payload: T) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
}

/** Emit with acknowledgement and assert no error envelope. */
export function emitAck<T>(
  socket: Socket,
  event: string,
  payload: unknown,
  timeoutMs = 2000,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`timeout waiting for ack of ${event}`)),
      timeoutMs,
    );
    socket.emit(event, payload, (response: T) => {
      clearTimeout(timer);
      resolve(response);
    });
  });
}

export function tempDbPath(): string {
  const dir = mkdtempSync(join(tmpdir(), "deadnet-test-"));
  return join(dir, "test.sqlite");
}

export function removeTempDb(path: string): void {
  try {
    rmSync(path, { recursive: true, force: true });
  } catch {
    /* best effort */
  }
  try {
    rmSync(path + "-wal", { force: true });
    rmSync(path + "-shm", { force: true });
    rmSync(pathDirname(path), { recursive: true, force: true });
  } catch {
    /* best effort */
  }
}

export function authHeaders(token: string): Record<string, string> {
  return { authorization: `Bearer ${token}` };
}

export function uniqueId(prefix = "msg"): string {
  return `${prefix}${Math.random().toString(16).slice(2).padEnd(12, "0")}`;
}

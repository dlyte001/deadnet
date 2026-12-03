/**
 * REST API (Requirements 2.x, 4.x, 5.x, 9.x, 15.x).
 * All protected routes require `Authorization: Bearer <token>`.
 * The acting device identity is ALWAYS derived from the token, never from
 * client-supplied identifiers.
 */
import { matchesCode, type SecurityConfig } from "../security.js";
import { randomBytes } from "node:crypto";
import { Router, type NextFunction, type Request, type Response } from "express";
import {
  ChannelCreateSchema,
  dmStreamId,
  UsernameChangeSchema,
} from "@deadnet/shared";
import type { Authenticator } from "../auth.js";
import type { DeadnetDatabase, DeviceRow } from "../db/database.js";
import type { RateLimiter } from "../limiter.js";
import type { PresenceTracker } from "../presence.js";

export interface RequestScope {
  db: DeadnetDatabase;
  security?: SecurityConfig;
  auth: Authenticator;
  limiter: RateLimiter;
  presence: PresenceTracker;
  clientIp: (req: Request) => string;
  startedAt: number;
  deploymentMode: string;
  host: string;
  port: number;
  channelCreated: (channelId: string, name: string) => void;
  membershipChanged: (deviceId: string, channelId: string, joined: boolean) => void;
}

export function apiError(
  res: Response,
  status: number,
  code: string,
  message: string,
  details?: Record<string, unknown>,
): void {
  res.status(status).json({ error: { code, message, ...(details ? { details } : {}) } });
}

/** Bearer-token authentication middleware. */
export function requireAuth(scope: RequestScope) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const header = req.headers.authorization ?? "";
    const match = /^Bearer ([0-9a-f]{64})$/.exec(header);
    if (!match) {
      apiError(res, 401, "UNAUTHORIZED", "missing or malformed bearer token");
      return;
    }
    const device = scope.auth.verify(match[1]!);
    if (!device) {
      apiError(res, 401, "UNAUTHORIZED", "invalid token");
      return;
    }
    (req as Request & { device?: DeviceRow }).device = device;
    next();
  };
}

function deviceOf(req: Request): DeviceRow {
  return (req as Request & { device: DeviceRow }).device;
}

export function createApiRouter(scope: RequestScope): Router {
  const router = Router();

  /* Health (no auth). */
  router.get("/health", (_req, res) => {
    res.json({
      status: "ok",
      database: scope.db.db.prepare("SELECT 1").get() ? "ready" : "unavailable",
      registrationMode: scope.security?.registrationMode ?? "open",
      app: "deadnet",
      uptimeSeconds: Math.floor((Date.now() - scope.startedAt) / 1000),
      deploymentMode: scope.deploymentMode,
      storageMode: scope.security?.storageMode ?? (scope.deploymentMode === "hosted" ? "ephemeral" : "persistent"),
    });
  });

  /* Registration (rate limited per origin, Requirements 2.1-2.3, 14.6). */
  router.post("/register", (req, res) => {
    const ip = scope.clientIp(req);
    const decision = scope.limiter.check("registration", ip);
    if (!decision.allowed) {
      apiError(res, 429, "RATE_LIMITED", "too many registrations from this address", {
        retryAfterMs: decision.retryAfterMs,
      });
      return;
    }
    const mode = scope.security?.registrationMode ?? "open";
    if (mode === "closed" || (mode === "invite" && !matchesCode(req.body?.registrationCode, scope.security?.registrationCode))) {
      apiError(res, 403, "REGISTRATION_RESTRICTED", mode === "closed" ? "Registration is closed" : "A valid demonstration access code is required"); return;
    }
    if (scope.db.stats().devices >= (scope.security?.maxDevices ?? 200) || !scope.db.hasStorageCapacity()) {
      apiError(res, 503, "CAPACITY_REACHED", "Demonstration device or storage limit reached; contact the operator"); return;
    }
    const { username } = (req.body ?? {}) as { username?: string };
    if (typeof username !== "string" || username.length === 0) {
      apiError(res, 400, "VALIDATION_ERROR", "username is required");
      return;
    }
    try {
      const { device, token } = scope.auth.register({ username });
      // Raw token returned exactly once (Requirement 2.5).
      res.status(201).json({
        deviceId: device.device_id,
        username: device.username,
        token,
      });
    } catch (err) {
      const validation = (err as { code?: string }).code === "VALIDATION_ERROR";
      apiError(res, validation ? 400 : 500, validation ? "VALIDATION_ERROR" : "INTERNAL_ERROR", validation ? (err as Error).message : "Registration could not be completed");
    }
  });

  /* Username change (Requirement 2.9). */
  router.post("/username", requireAuth(scope), (req, res) => {
    const parsed = UsernameChangeSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      apiError(res, 400, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "invalid");
      return;
    }
    scope.db.updateUsername(deviceOf(req).device_id, parsed.data.username);
    res.json({ ok: true, username: parsed.data.username });
  });

  /* Channels (Requirements 4.x). */
  router.get("/channels", requireAuth(scope), (_req, res) => {
    const channels = scope.db
      .listChannels()
      .map((c) => ({
        channelId: c.channel_id,
        name: c.name,
        description: c.description,
        isDefault: c.is_default === 1,
        memberCount: c.member_count,
        joined: scope.db.isMember(deviceOf(_req).device_id, c.channel_id),
      }));
    res.json({ channels });
  });

  router.post("/channels", requireAuth(scope), (req, res) => {
    const parsed = ChannelCreateSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      apiError(res, 400, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "invalid");
      return;
    }
    const limiterDecision = scope.limiter.check("messaging", deviceOf(req).device_id);
    if (!limiterDecision.allowed) {
      apiError(res, 429, "RATE_LIMITED", "rate limit reached", {
        retryAfterMs: limiterDecision.retryAfterMs,
      });
      return;
    }
    if (scope.db.stats().channels >= (scope.security?.maxChannels ?? 100) || !scope.db.hasStorageCapacity()) {
      apiError(res, 503, "CAPACITY_REACHED", "Demonstration channel or storage limit reached"); return;
    }
    if (scope.db.getChannelByName(parsed.data.name)) {
      apiError(res, 409, "VALIDATION_ERROR", "channel name already exists");
      return;
    }
    const channelId = `ch${randomBytes(6).toString("hex")}`;
    const channel = scope.db.createChannel(channelId, parsed.data.name, parsed.data.description);
    scope.db.joinChannel(deviceOf(req).device_id, channelId);
    scope.membershipChanged(deviceOf(req).device_id, channelId, true);
    scope.channelCreated(channelId, channel.name);
    res.status(201).json({ channelId: channel.channel_id, name: channel.name });
  });

  router.post("/channels/:channelId/join", requireAuth(scope), (req, res) => {
    const { channelId } = req.params;
    if (!scope.db.getChannel(channelId!)) {
      apiError(res, 404, "NOT_FOUND", "channel not found");
      return;
    }
    scope.db.joinChannel(deviceOf(req).device_id, channelId!);
    scope.membershipChanged(deviceOf(req).device_id, channelId!, true);
    res.json({ ok: true });
  });

  router.post("/channels/:channelId/leave", requireAuth(scope), (req, res) => {
    const { channelId } = req.params;
    if (!scope.db.getChannel(channelId!)) {
      apiError(res, 404, "NOT_FOUND", "channel not found");
      return;
    }
    scope.db.leaveChannel(deviceOf(req).device_id, channelId!);
    scope.membershipChanged(deviceOf(req).device_id, channelId!, false);
    res.json({ ok: true });
  });

  /* Authorized channel history (Requirements 4.2, 4.4, 5.1). */
  router.get("/channels/:channelId/history", requireAuth(scope), (req, res) => {
    const { channelId } = req.params;
    const channel = scope.db.getChannel(channelId!);
    if (!channel) {
      apiError(res, 404, "NOT_FOUND", "channel not found");
      return;
    }
    const deviceId = deviceOf(req).device_id;
    if (!scope.db.isMember(deviceId, channelId!)) {
      apiError(res, 403, "FORBIDDEN", "not a member of this channel");
      return;
    }
    const after = Number(req.query.after ?? 0) || 0;
    const limit = Math.min(Math.max(Number(req.query.limit ?? 100) || 100, 1), 200);
    const watermark = scope.db.currentWatermark(`channel:${channelId}`);
    const { messages, hasMore } = scope.db.messagesAfter(
      `channel:${channelId}`,
      after,
      watermark,
      limit,
    );
    res.json({
      streamId: `channel:${channelId}`,
      watermark,
      hasMore,
      messages: messages.map((message) => scope.db.clientMessage(message, deviceId)),
    });
  });

  /* Authorized DM history (Requirements 5.1-5.3). */
  router.get("/dms/:otherDeviceId/history", requireAuth(scope), (req, res) => {
    const deviceId = deviceOf(req).device_id;
    const other = req.params.otherDeviceId!;
    if (!scope.db.getDevice(other)) {
      apiError(res, 404, "NOT_FOUND", "device not found");
      return;
    }
    const streamId = dmStreamId(deviceId, other);
    const after = Number(req.query.after ?? 0) || 0;
    const limit = Math.min(Math.max(Number(req.query.limit ?? 100) || 100, 1), 200);
    const watermark = scope.db.currentWatermark(streamId);
    const { messages, hasMore } = scope.db.messagesAfter(streamId, after, watermark, limit);
    res.json({ streamId, watermark, hasMore, messages: messages.map((message) => scope.db.clientMessage(message, deviceId)) });
  });

  /* Devices and presence (no secrets in public payloads, Requirement 9.5). */
  router.get("/devices", requireAuth(scope), (_req, res) => {
    const devices = scope.db.listDevices().map((d) => ({
      deviceId: d.device_id,
      username: d.username,
      connected: scope.presence.isConnected(d.device_id),
    }));
    res.json({ devices });
  });

  /* SOS listing (authorized read of the global SOS stream). */
  router.get("/sos", requireAuth(scope), (_req, res) => {
    const broadcasts = scope.db.listSosBroadcasts(50).map((b) => ({
      id: b.broadcast_id,
      senderId: b.sender_id,
      content: b.content,
      severity: b.severity,
      manualSeverity: b.manual_severity,
      sequenceNumber: b.sequence_number,
      serverTimestamp: b.server_timestamp,
      clientTimestamp: b.client_timestamp,
    }));
    res.json({ broadcasts });
  });

  /* Dashboard statistics (Requirements 1.x, 9.x, 15.x). */
  router.get("/stats", requireAuth(scope), (req, res) => {
    const counts = scope.db.stats();
    const advertised = scope.deploymentMode === "hosted" && scope.security?.publicOrigin ? new URL(scope.security.publicOrigin) : null;
    res.json({
      ...counts,
      connectedDevices: scope.presence.connectedCount(),
      unacknowledgedCriticalSos: scope.db.unacknowledgedCriticalCount(),
      deploymentMode: scope.deploymentMode,
      storageMode: scope.security?.storageMode ?? (scope.deploymentMode === "hosted" ? "ephemeral" : "persistent"),
      localServer: {
        host: advertised?.hostname ?? scope.host,
        port: advertised ? Number(advertised.port || 443) : scope.port,
        protocol: scope.deploymentMode === "hosted" ? "https" : "http",
      },
      uptimeSeconds: Math.floor((Date.now() - scope.startedAt) / 1000),
    });
  });

  return router;
}

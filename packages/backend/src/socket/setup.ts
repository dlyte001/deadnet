/**
 * Socket.IO realtime pipeline (Requirements 2.5, 3.x, 6.x, 8.x, 9.x, 18.x).
 *
 * Handshake auth: { deviceId, token }. The acting device is resolved from the
 * token hash; client-supplied deviceId is only a hint, never trusted.
 */
import type { Server as HttpServer } from "node:http";
import { Server, type Socket } from "socket.io";
import {
  HumanSosAckSchema,
  isDmParticipant,
  MessageSubmissionSchema,
  parseStreamId,
  RecipientAckSchema,
  SOS_GLOBAL_STREAM,
  SosSubmissionSchema,
  SyncRequestSchema,
  type Message,
} from "@deadnet/shared";
import type { networkPolicy } from "../security.js";
import type { Authenticator } from "../auth.js";
import { type DeadnetDatabase, type DeviceRow } from "../db/database.js";
import { channelStreamId, dmStreamId } from "@deadnet/shared";
import type { RateLimiter } from "../limiter.js";
import type { PresenceTracker } from "../presence.js";

export interface SocketScope {
  db: DeadnetDatabase;
  auth: Authenticator;
  limiter: RateLimiter;
  presence: PresenceTracker;
  io: Server;
  policy?: ReturnType<typeof networkPolicy>;
  maxConnections?: number;
}

interface AuthedSocket extends Socket {
  data: { device: DeviceRow };
}

function socketError(code: string, message: string, details?: Record<string, unknown>) {
  return { error: { code, message, ...(details ? { details } : {}) } };
}

function deviceRoom(deviceId: string): string {
  return `device:${deviceId}`;
}

export function createSocketServer(httpServer: HttpServer, scope: Omit<SocketScope, "io">): Server {
  const io = new Server(httpServer, {
    maxHttpBufferSize: 8 * 1024,
    // Handshake validation also covers WebSockets, which are not protected by CORS.
    cors: { origin: scope.policy?.corsOrigins ?? false },
    allowRequest: (req, done) => {
      const policy = scope.policy;
      policy?.diagnose(req, "socket");
      const allowed = io.engine.clientsCount < (scope.maxConnections ?? 100) && (!policy || (policy.originAllowed(req, req.headers.origin) && (!policy.hosted || policy.secure(req)))) &&
        scope.limiter.check("connect", policy?.clientIp(req) ?? req.socket.remoteAddress ?? "unknown").allowed;
      done(null, allowed);
    },
  });
  const full: SocketScope = { ...scope, io };
  const invalidIdentity = () => Object.assign(new Error("AUTH_INVALID"), {
    // An invalid hosted identity is terminal. No tokens or account details are exposed.
    data: { hostedIdentityRejected: Boolean(scope.policy?.hosted) },
  });

  io.use((socket, next) => {
    const auth = (socket.handshake.auth ?? {}) as { deviceId?: string; token?: string };
    if (typeof auth.token !== "string") {
      next(invalidIdentity());
      return;
    }
    const device = full.auth.verify(auth.token);
    if (!device) {
      next(invalidIdentity());
      return;
    }
    if (io.engine.clientsCount > (scope.maxConnections ?? 100) || scope.presence.socketIds(device.device_id).length >= 5) {
      next(new Error("CONNECTION_LIMIT")); return;
    }
    // Hint only: identity always comes from the verified token record.
    socket.data.device = device;
    next();
  });

  io.on("connection", (raw: Socket) => {
    const socket = raw as AuthedSocket;
    const device = socket.data.device;
    const deviceId = device.device_id;
    socket.use(([event], next) => {
      if (["message:submit", "sos:submit"].includes(event)) { next(); return; }
      if (!full.limiter.check("control", deviceId).allowed) { next(new Error("RATE_LIMITED")); return; }
      next();
    });
    socket.on("error", () => socket.emit("ratelimit:rejected", { reason: "control event rate limit reached" }));

    /* Join rooms: own device room, SOS stream, memberships, known DMs. */
    socket.join(deviceRoom(deviceId));
    socket.join(SOS_GLOBAL_STREAM);
    for (const channelId of full.db.listMemberships(deviceId)) {
      socket.join(channelStreamId(channelId));
    }
    for (const streamId of full.db.dmStreamsFor(deviceId)) {
      socket.join(streamId);
    }
    socket.join("authenticated");

    const firstConnection = full.presence.addSocket(deviceId, socket.id);
    full.db.touchDevice(deviceId);
    if (firstConnection) {
      io.to("authenticated").emit("device:connected", {
        deviceId,
        username: device.username,
      });
    }

    socket.emit("hello", {
      deviceId,
      username: device.username,
      memberships: full.db.listMemberships(deviceId),
      dmStreams: full.db.dmStreamsFor(deviceId),
      sosWatermark: full.db.currentWatermark(SOS_GLOBAL_STREAM),
    });

    /* Make every socket of a device join a stream room. */
    function joinDeviceToStream(targetDeviceId: string, streamId: string): void {
      for (const id of full.presence.socketIds(targetDeviceId)) {
        io.sockets.sockets.get(id)?.join(streamId);
      }
    }

    /* ---------------------------------------------------------- */
    /* message:submit                                              */
    /* ---------------------------------------------------------- */
    socket.on("message:submit", (payload: unknown, ack?: (r: unknown) => void) => {
      const respond = (response: unknown) => ack?.(response);
      const parsed = MessageSubmissionSchema.safeParse(payload);
      if (!parsed.success) {
        respond(socketError("VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "invalid"));
        return;
      }
      const data = parsed.data;
      if (data.kind === "sos") {
        respond(socketError("VALIDATION_ERROR", "use sos:submit for emergency broadcasts"));
        return;
      }

      const rate = full.limiter.check("messaging", deviceId);
      if (!rate.allowed) {
        socket.emit("ratelimit:rejected", { reason: "messaging" });
        respond(socketError("RATE_LIMITED", "message rate limit reached", {
          retryAfterMs: rate.retryAfterMs,
        }));
        return;
      }

      /* Idempotent duplicate / conflict handling (Requirements 8.8, 8.13). */
      const existing = full.db.getMessage(data.id);
      if (existing) {
        const sameSender = existing.sender_id === deviceId;
        const samePayload =
          existing.content === data.content &&
          existing.stream_id === data.streamId &&
          existing.kind === data.kind &&
          existing.severity === data.severity;
        if (sameSender && samePayload) {
          // Safe retry: acknowledge the original without rebroadcasting.
          respond({
            id: existing.id,
            status: "sent",
            sequenceNumber: existing.sequence_number,
            serverTimestamp: existing.server_timestamp,
            duplicate: true,
            deliveredCount: full.db.deliveryCounts(existing.id).delivered,
            recipientCount: full.db.deliveryCounts(existing.id).total,
          });
          return;
        }
        respond(
          socketError("ID_CONFLICT", "message identifier already used with different content or sender"),
        );
        return;
      }

      /* Stream authorization. */
      const ref = parseStreamId(data.streamId);
      if (!ref) {
        respond(socketError("VALIDATION_ERROR", "malformed stream identifier"));
        return;
      }
      let recipientIds: string[] = [];
      if (ref.kind === "channel") {
        const channelId = ref.channelId!;
        if (!full.db.getChannel(channelId)) {
          respond(socketError("NOT_FOUND", "channel not found"));
          return;
        }
        if (!full.db.isMember(deviceId, channelId)) {
          respond(socketError("FORBIDDEN", "not a member of this channel"));
          return;
        }
        recipientIds = full.db.channelMemberIds(channelId).filter((id) => id !== deviceId);
      } else if (ref.kind === "dm") {
        const [a, b] = ref.participants!;
        if (deviceId !== a && deviceId !== b) {
          respond(socketError("FORBIDDEN", "not a participant of this conversation"));
          return;
        }
        const other = a === deviceId ? b : a;
        if (!full.db.getDevice(other)) {
          respond(socketError("NOT_FOUND", "target device not found"));
          return;
        }
        recipientIds = [other];
      } else {
        respond(socketError("VALIDATION_ERROR", "wrong stream kind"));
        return;
      }

      /* Atomic persistence (Requirements 3.1, 8.1). */
      let persisted: { sequence: number; serverTimestamp: string };
      try {
        persisted = full.db.persistMessage({
          id: data.id,
          streamId: data.streamId,
          kind: data.kind,
          senderId: deviceId,
          senderUsername: device.username,
          content: data.content,
          severity: data.severity,
          clientTimestamp: data.clientTimestamp,
          recipientIds,
        });
      } catch (error) {
        const capacity = (error as { code?: string }).code === "CAPACITY_REACHED" || (error as { code?: string }).code === "SQLITE_FULL";
        respond(socketError(capacity ? "CAPACITY_REACHED" : "INTERNAL_ERROR", capacity ? "Demonstration storage limit reached; contact the operator" : "persistence failed"));
        return;
      }

      /* Acknowledge only after commit (Requirement 3.1). */
      respond({
        id: data.id,
        status: "sent",
        sequenceNumber: persisted.sequence,
        serverTimestamp: persisted.serverTimestamp,
        deliveredCount: 0,
        recipientCount: recipientIds.length,
      });

      /* Best-effort broadcast; recovery via sync (Requirement 3.10). */
      if (ref.kind === "dm") {
        joinDeviceToStream(ref.participants![0], data.streamId);
        joinDeviceToStream(ref.participants![1], data.streamId);
      }
      const broadcast: Message = {
        id: data.id,
        streamId: data.streamId,
        kind: data.kind,
        senderId: deviceId,
        senderUsername: device.username,
        content: data.content,
        status: "sent",
        sequenceNumber: persisted.sequence,
        clientTimestamp: data.clientTimestamp,
        serverTimestamp: persisted.serverTimestamp,
        severity: data.severity,
      };
      io.to(data.streamId).emit("message:new", broadcast);
    });

    /* ---------------------------------------------------------- */
    /* sos:submit                                                  */
    /* ---------------------------------------------------------- */
    socket.on("sos:submit", (payload: unknown, ack?: (r: unknown) => void) => {
      const respond = (response: unknown) => ack?.(response);
      const parsed = SosSubmissionSchema.safeParse(payload);
      if (!parsed.success) {
        respond(socketError("VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "invalid"));
        return;
      }
      const data = parsed.data;
      const rate = full.limiter.check("sos", deviceId);
      if (!rate.allowed) {
        // Explicit, user-visible rejection — never silent (Requirement 14.8).
        socket.emit("ratelimit:rejected", { reason: "sos" });
        respond(socketError("RATE_LIMITED", "SOS rate limit reached", {
          retryAfterMs: rate.retryAfterMs,
        }));
        return;
      }

      const existing = full.db.getMessage(data.id);
      if (existing) {
        const sameSender = existing.sender_id === deviceId;
        const previousSos = full.db.getSosBroadcast(data.id);
        const samePayload = existing.kind === "sos" && existing.stream_id === SOS_GLOBAL_STREAM &&
          existing.content === data.content && existing.severity === data.severity &&
          previousSos?.manual_severity === (data.manualOverride ? data.severity : data.manualSeverity);
        if (sameSender && samePayload) {
          respond({
            id: existing.id,
            status: "sent",
            sequenceNumber: existing.sequence_number,
            serverTimestamp: existing.server_timestamp,
            duplicate: true,
            deliveredCount: full.db.deliveryCounts(existing.id).delivered,
            recipientCount: full.db.deliveryCounts(existing.id).total,
          });
          return;
        }
        respond(socketError("ID_CONFLICT", "identifier already used"));
        return;
      }

      const recipientIds = full.db
        .listDevices()
        .map((d) => d.device_id)
        .filter((id) => id !== deviceId);

      let persisted: { sequence: number; serverTimestamp: string };
      try {
        persisted = full.db.persistMessage({
          id: data.id,
          streamId: SOS_GLOBAL_STREAM,
          kind: "sos",
          senderId: deviceId,
          senderUsername: device.username,
          content: data.content,
          severity: data.severity, // user-selected severity, never downgraded (Req 6.2)
          clientTimestamp: data.clientTimestamp,
          recipientIds,
          sos: {
            manualSeverity: data.manualOverride ? data.severity : data.manualSeverity,
            classification: JSON.stringify({
              source: "none",
              severity: data.suggestedSeverity ?? "unknown",
              requiresHumanReview: true,
            }),
          },
        });
      } catch (error) {
        const capacity = (error as { code?: string }).code === "CAPACITY_REACHED" || (error as { code?: string }).code === "SQLITE_FULL";
        respond(socketError(capacity ? "CAPACITY_REACHED" : "INTERNAL_ERROR", capacity ? "Demonstration storage limit reached; contact the operator" : "persistence failed"));
        return;
      }

      respond({
        id: data.id,
        status: "sent",
        sequenceNumber: persisted.sequence,
        serverTimestamp: persisted.serverTimestamp,
        deliveredCount: 0,
        recipientCount: recipientIds.length,
      });

      io.to(SOS_GLOBAL_STREAM).emit("sos:new", {
        id: data.id,
        senderId: deviceId,
        senderUsername: device.username,
        content: data.content,
        severity: data.severity,
        manualSeverity: data.manualOverride ? data.severity : data.manualSeverity,
        sequenceNumber: persisted.sequence,
        serverTimestamp: persisted.serverTimestamp,
        clientTimestamp: data.clientTimestamp,
      });
    });

    /* ---------------------------------------------------------- */
    /* ack:received (automatic device delivery receipts)           */
    /* ---------------------------------------------------------- */
    socket.on("ack:received", (payload: unknown, ack?: (r: unknown) => void) => {
      const respond = (response: unknown) => ack?.(response);
      const parsed = RecipientAckSchema.safeParse(payload);
      if (!parsed.success) {
        respond(socketError("VALIDATION_ERROR", "invalid acknowledgement"));
        return;
      }
      const { messageId, streamId } = parsed.data;
      const message = full.db.getMessage(messageId);
      if (!message || message.stream_id !== streamId) {
        respond(socketError("NOT_FOUND", "unknown message"));
        return;
      }
      const record = full.db.getDeliveryRecord(messageId, deviceId);
      if (!record) {
        respond(socketError("FORBIDDEN", "not a recipient of this message"));
        return;
      }
      const acknowledgedAt = full.db.acknowledgeDelivery(messageId, deviceId);
      if (acknowledgedAt === null) {
        respond(socketError("NOT_FOUND", "delivery record missing"));
        return;
      }
      const counts = full.db.deliveryCounts(messageId);
      respond({
        ok: true,
        messageId,
        acknowledgedAt,
        idempotent: record.acknowledged_at !== null,
      });
      // Notify the sender only after the durable record (Requirement 3.7).
      const senderId = full.db.senderOfMessage(messageId);
      if (senderId) {
        io.to(deviceRoom(senderId)).emit("message:status", {
          id: messageId,
          streamId,
          recipientId: deviceId,
          status: "delivered",
          deliveredCount: counts.delivered,
          recipientCount: counts.total,
        });
      }
    });

    /* ---------------------------------------------------------- */
    /* sos:acknowledge (human acknowledgement, separate channel)   */
    /* ---------------------------------------------------------- */
    socket.on("sos:acknowledge", (payload: unknown, ack?: (r: unknown) => void) => {
      const respond = (response: unknown) => ack?.(response);
      const parsed = HumanSosAckSchema.safeParse({
        ...((payload ?? {}) as object),
        acknowledgedBy: deviceId,
        acknowledgedAt: new Date().toISOString(),
      });
      if (!parsed.success) {
        respond(socketError("VALIDATION_ERROR", "invalid acknowledgement"));
        return;
      }
      const broadcast = full.db.getSosBroadcast(parsed.data.broadcastId);
      if (!broadcast) {
        respond(socketError("NOT_FOUND", "unknown broadcast"));
        return;
      }
      const at = full.db.acknowledgeSos(parsed.data.broadcastId, deviceId);
      respond({ ok: true, broadcastId: parsed.data.broadcastId, acknowledgedAt: at });
      io.to("authenticated").emit("sos:acknowledged", {
        broadcastId: parsed.data.broadcastId,
        acknowledgedBy: deviceId,
        acknowledgedAt: at,
        acknowledgedCount: full.db.sosAcknowledgedCount(parsed.data.broadcastId),
      });
    });

    /* ---------------------------------------------------------- */
    /* sync:request                                                */
    /* ---------------------------------------------------------- */
    socket.on("sync:request", (payload: unknown, ack?: (r: unknown) => void) => {
      const respond = (response: unknown) => ack?.(response);
      const parsed = SyncRequestSchema.safeParse(payload);
      if (!parsed.success) {
        respond(socketError("VALIDATION_ERROR", "invalid sync request"));
        return;
      }

      const memberships = new Set(full.db.listMemberships(deviceId));
      const dmStreams = new Set(full.db.dmStreamsFor(deviceId));
      const LIMIT = 100;

      const result = parsed.data.streams.map(({ streamId, cursor }) => {
        const ref = parseStreamId(streamId);
        let authorized = false;
        if (ref?.kind === "sos") authorized = true;
        else if (ref?.kind === "channel") authorized = ref.channelId !== null && memberships.has(ref.channelId);
        else if (ref?.kind === "dm") authorized = isDmParticipant(deviceId, streamId) && dmStreams.has(streamId);

        if (!authorized) {
          return { streamId, authorized: false, messages: [], watermark: 0, hasMore: false };
        }
        const watermark = full.db.currentWatermark(streamId);
        const { messages, hasMore } = full.db.messagesAfter(streamId, cursor, watermark, LIMIT);
        return {
          streamId,
          authorized: true,
          watermark,
          hasMore,
          messages: messages.map((message) => full.db.clientMessage(message, deviceId)),
          statuses: full.db.deliverySnapshot(deviceId, streamId, Math.min(cursor, watermark)),
        };
      });

      /* Stream discovery: authorized streams the device may not know yet. */
      const discover = [
        SOS_GLOBAL_STREAM,
        ...[...memberships].map((c) => channelStreamId(c)),
        ...dmStreams,
      ].map((streamId) => ({
        streamId,
        watermark: full.db.currentWatermark(streamId),
      }));

      respond({ streams: result, discover });
    });

    socket.on("disconnect", () => {
      const lastSocket = full.presence.removeSocket(deviceId, socket.id);
      if (lastSocket) {
        io.to("authenticated").emit("device:disconnected", { deviceId });
      }
    });
  });

  return io;
}

export { channelStreamId, dmStreamId };

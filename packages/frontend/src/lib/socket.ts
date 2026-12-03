/**
 * Socket.IO client with token handshake and exponential backoff.
 */
import { io, type Socket } from "socket.io-client";

export interface HelloEvent {
  deviceId: string;
  username: string;
  memberships: string[];
  dmStreams: string[];
  sosWatermark: number;
}

export interface MessageStatusEvent {
  id: string;
  streamId: string;
  recipientId: string;
  status: "delivered";
  deliveredCount: number;
  recipientCount: number;
}

export interface SosNewEvent {
  id: string;
  senderId: string;
  senderUsername: string;
  content: string;
  severity: "info" | "warning" | "critical" | "life-threatening";
  manualSeverity: string | null;
  sequenceNumber: number;
  serverTimestamp: string;
  clientTimestamp: string;
}

export interface SosAcknowledgedEvent {
  broadcastId: string;
  acknowledgedBy: string;
  acknowledgedAt: string;
  acknowledgedCount: number;
}

export interface SyncStreamResult {
  streamId: string;
  authorized: boolean;
  watermark: number;
  hasMore: boolean;
  messages: import("@deadnet/shared").Message[];
  statuses?: Array<{ id: string; streamId: string; status: "sent" | "delivered"; deliveredCount: number; recipientCount: number }>;
}

export interface SyncResponse {
  streams: SyncStreamResult[];
  discover: Array<{ streamId: string; watermark: number }>;
}

export function connectSocket(
  backendUrl: string,
  token: string,
  deviceId: string,
): Socket {
  return io(backendUrl, {
    auth: { token, deviceId },
    transports: ["websocket", "polling"],
    autoConnect: false,
    reconnection: true,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 10000,
  });
}

/** Emit with acknowledgement, promisified. */
export function emitWithAck<T>(socket: Socket, event: string, payload: unknown, timeoutMs = 8000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`ack timeout: ${event}`)), timeoutMs);
    socket.emit(event, payload, (response: T) => {
      clearTimeout(timer);
      resolve(response);
    });
  });
}

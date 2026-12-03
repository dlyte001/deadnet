/**
 * DEADNET shared domain types.
 * Requirements: 3.3, 6.1, 11.x, 14.x
 */
import type { MESSAGE_KINDS, MESSAGE_STATUSES, SEVERITY_LEVELS } from "./constants.js";

export type SeverityLevel = (typeof SEVERITY_LEVELS)[number];
export type MessageStatus = (typeof MESSAGE_STATUSES)[number];
export type MessageKind = (typeof MESSAGE_KINDS)[number];

/**
 * Advisory emergency classification outcome (Requirements 11.x).
 * `severity: "unknown"` marks a report requiring human review.
 */
export interface ClassificationOutcome {
  severity: SeverityLevel | "unknown";
  category:
    | "medical"
    | "fire"
    | "flood"
    | "structural"
    | "resources"
    | "security"
    | "other"
    | "unknown";
  /** Where the classification came from; "unknown" outcomes require human review. */
  source: "deterministic" | "ollama" | "none";
  requiresHumanReview: boolean;
  /** True when the user manually overrode the suggested severity (Requirements 6.2). */
  manualOverride: boolean;
}

/** A registered device (Requirements 2.x). Server stores only the token hash. */
export interface Device {
  deviceId: string;
  username: string;
  /** ISO timestamp of initial registration. */
  registeredAt: string;
  /** ISO timestamp of the last authenticated activity. */
  lastSeenAt: string;
}

/** A public communication channel (Requirements 4.x). */
export interface Channel {
  channelId: string;
  name: string;
  description: string;
  createdAt: string;
  isDefault: boolean;
}

export interface ChannelMembership {
  channelId: string;
  deviceId: string;
  joinedAt: string;
  /** Server sequence watermark captured when the device joined (Requirements 4.2). */
  joinWatermark: number;
}

/** Canonical stream identifier: channel:{id} | dm:{a}:{b} | sos:global */
export type StreamId = string;

export type StreamKind = "channel" | "dm" | "sos";

/** Parsed stream reference. */
export interface StreamRef {
  kind: StreamKind;
  /** Channel ID for channel streams, null otherwise. */
  channelId: string | null;
  /** Sorted device ID pair for DM streams, null otherwise. */
  participants: [string, string] | null;
}

/** A message in a stream (Requirements 3.x). */
export interface Message {
  /** Client-generated unique message identifier (UUID). */
  id: string;
  streamId: StreamId;
  kind: MessageKind;
  senderId: string;
  senderUsername: string;
  content: string;
  status: MessageStatus;
  /** Per-stream server-assigned sequence number (1-based). */
  sequenceNumber: number | null;
  /** Untrusted client composition timestamp (ISO). Ordering uses server sequences. */
  clientTimestamp: string;
  /** Server persistence timestamp (ISO), set on `sent`. */
  serverTimestamp: string | null;
  severity: SeverityLevel | "unknown";
  /** Durable device delivery counts when supplied to the sender. */
  /** False for historical messages where this device was not an intended recipient. */
  receiptRequired?: boolean;
  deliveredCount?: number;
  recipientCount?: number;
}

/** SOS broadcast (Requirements 6.x, 18.x). */
export interface SosBroadcast {
  id: string;
  senderId: string;
  senderUsername: string;
  content: string;
  severity: SeverityLevel;
  /** Server sequence number in the sos:global stream. */
  sequenceNumber: number;
  serverTimestamp: string;
  clientTimestamp: string;
  classification: ClassificationOutcome;
  manualSeverity: SeverityLevel | null;
}

/**
 * Delivery tracking (Requirements 3.x, 8.7).
 * `kind: "device"` = automatic delivery acknowledgement.
 * `kind: "human"` = explicit human acknowledgement of an SOS alert.
 */
export interface DeliveryRecord {
  messageId: string;
  streamId: StreamId;
  recipientId: string;
  kind: "device" | "human";
  /** ISO timestamp of the durable acknowledgement. */
  acknowledgedAt: string | null;
}

/** Synchronization cursor per stream (Requirements 4.2, 8.6). */
export interface SynchronizationCursor {
  streamId: StreamId;
  /** Largest n such that sequences 1..n are all durably received. */
  cursor: number;
}

/** Server-side watermark bounding a synchronization request (Requirements 8.3). */
export interface SyncWatermark {
  streamId: StreamId;
  watermark: number;
}

/* ------------------------------------------------------------------ */
/* Socket event payload types (Requirements 3.x, 8.x, 18.x)           */
/* ------------------------------------------------------------------ */

export interface DeviceRegistrationPayload {
  deviceId: string;
  username: string;
}

export interface DeviceAuthPayload {
  deviceId: string;
  token: string;
}

export interface MessageSubmitPayload {
  id: string;
  streamId: StreamId;
  kind: MessageKind;
  content: string;
  clientTimestamp: string;
  severity: SeverityLevel | "unknown";
}

export interface MessageAckPayload {
  id: string;
  status: Extract<MessageStatus, "sent" | "failed">;
  sequenceNumber: number | null;
  serverTimestamp: string | null;
  error?: DeadnetError;
}

export interface SyncRequestPayload {
  streams: Array<{ streamId: StreamId; cursor: number }>;
}

export interface RecipientAckPayload {
  messageId: string;
  streamId: StreamId;
  kind: "device";
}

export interface HumanSosAckPayload {
  broadcastId: string;
  acknowledgedBy: string;
  acknowledgedAt: string;
}

export interface SosSubmitPayload {
  id: string;
  content: string;
  severity: SeverityLevel;
  manualSeverity: SeverityLevel | null;
  clientTimestamp: string;
}

/* ------------------------------------------------------------------ */
/* Standard error types (Requirements 14.x)                           */
/* ------------------------------------------------------------------ */

export const ERROR_CODES = [
  "VALIDATION_ERROR",
  "UNAUTHORIZED",
  "FORBIDDEN",
  "NOT_FOUND",
  "ID_CONFLICT",
  "RATE_LIMITED",
  "PAYLOAD_TOO_LARGE",
  "INTERNAL_ERROR",
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

/** Uniform error envelope used by REST and Socket.IO. */
export interface DeadnetError {
  code: ErrorCode;
  message: string;
  details?: Record<string, unknown>;
}

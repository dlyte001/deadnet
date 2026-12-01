/**
 * DEADNET shared constants.
 * Requirements: 1.1, 3.3, 6.1, 14.x
 */

/** Valid emergency severity levels (Requirements 6.x). "unknown" is NOT a member. */
export const SEVERITY_LEVELS = [
  "info",
  "warning",
  "critical",
  "life-threatening",
] as const;

/** Message lifecycle statuses (Requirements 3.x). */
export const MESSAGE_STATUSES = [
  "queued",
  "sent",
  "delivered",
  "failed",
  "simulated",
] as const;

/** Message kinds (Requirements 3.3, 4.x, 6.x). */
export const MESSAGE_KINDS = ["channel", "dm", "sos"] as const;

/** Content limits (Requirements 14.1-14.3). */
export const LIMITS = {
  /** Maximum message content length in characters. */
  messageContentChars: 2000,
  /** Maximum total serialized payload size in bytes. */
  payloadBytes: 4096,
  /** Maximum username length. */
  usernameChars: 32,
  /** Minimum username length. */
  usernameMinChars: 1,
  /** Maximum channel name length. */
  channelNameChars: 64,
} as const;

/** Rate limits (Requirements 14.6-14.9). Sliding window per device/origin. */
export const RATE_LIMITS = {
  /** Device messaging: 60 messages per minute per device. */
  messaging: { limit: 60, windowMs: 60_000 },
  /** SOS broadcasts: 10 per minute per device (rejected visibly, never silently). */
  sos: { limit: 10, windowMs: 60_000 },
  /** Registration: 10 per minute per origin. */
  registration: { limit: 10, windowMs: 60_000 },
} as const;

/** Approved command-centre palette (Requirements 13.x). */
export const PALETTE = {
  background: "#0B0F14",
  surface: "#151C26",
  primary: "#FF7849",
  emergency: "#EF4444",
  connected: "#22C55E",
} as const;

export const APP_NAME = "DEADNET";
export const APP_TAGLINE =
  "When the world goes offline, humanity stays connected.";

/**
 * DEADNET shared package.
 *
 * Pure domain types, constants, validation schemas and logic shared by the
 * frontend and backend. This package must stay free of I/O, DOM and network
 * dependencies so every export can be exercised by property-based tests.
 */

export const APP_NAME = "DEADNET" as const;
export const APP_TAGLINE = "When the world goes offline, humanity stays connected." as const;

/** Approved emergency command-centre palette (Requirements 13.x). */
export const PALETTE = {
  background: "#0B0F14",
  surface: "#151C26",
  primary: "#FF7849",
  emergency: "#EF4444",
  connected: "#22C55E",
} as const;

/** Message lifecycle statuses (Requirements 3.x). */
export type MessageStatus =
  | "queued"
  | "sent"
  | "delivered"
  | "failed"
  | "simulated";

export function isMessageStatus(value: unknown): value is MessageStatus {
  return (
    value === "queued" ||
    value === "sent" ||
    value === "delivered" ||
    value === "failed" ||
    value === "simulated"
  );
}

export { APP_NAME as appName, PALETTE as palette };

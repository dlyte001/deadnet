/**
 * Pure sliding-window rate limiting (Requirements 14.6-14.9).
 * Server-side integration happens in Phase 3.
 */
import { RATE_LIMITS } from "../constants.js";

export interface RateLimitState {
  /** key -> event timestamps (ms) inside the current window. */
  readonly windows: ReadonlyMap<string, readonly number[]>;
}

export const emptyRateLimitState: RateLimitState = { windows: new Map() };

export interface RateLimitDecision {
  allowed: boolean;
  /** Milliseconds until the next event would be allowed (0 when allowed). */
  retryAfterMs: number;
  state: RateLimitState;
}

/**
 * Sliding-window transition. Pure: returns a NEW state.
 * Events older than the window are dropped from the state.
 */
export function applyRateLimit(
  state: RateLimitState,
  key: string,
  now: number,
  limit: number,
  windowMs: number,
): RateLimitDecision {
  const cutoff = now - windowMs;
  const recent = (state.windows.get(key) ?? []).filter((ts) => ts > cutoff);

  if (recent.length >= limit) {
    const oldestKept = recent[0]!;
    const retryAfterMs = Math.max(0, oldestKept + windowMs - now);
    return {
      allowed: false,
      retryAfterMs,
      state: { windows: new Map(state.windows).set(key, recent) },
    };
  }

  const next = [...recent, now];
  return {
    allowed: true,
    retryAfterMs: 0,
    state: { windows: new Map(state.windows).set(key, next) },
  };
}

/** Event-kind presets. SOS rejections are visible, never silent (Req 14.8). */
export function rateLimitForEvent(
  event: "messaging" | "sos" | "registration",
): { limit: number; windowMs: number } {
  return RATE_LIMITS[event];
}

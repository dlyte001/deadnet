/**
 * Server-side rate limiting wired to the shared sliding-window logic
 * (Requirements 14.6-14.9). Production limits come from the shared
 * constants; tests may inject permissive overrides for registration only.
 */
import {
  applyRateLimit,
  RATE_LIMITS,
  type RateLimitState,
} from "@deadnet/shared";

export type RateEvent = "messaging" | "sos" | "registration" | "http" | "control" | "connect";

export interface RateLimiterOptions {
  /** Override the registration limit (tests registering many devices). */
  registration?: { limit: number; windowMs: number };
  /** Override the messaging limit (tests bulk-sending). */
  messaging?: { limit: number; windowMs: number };
  /** Override the SOS limit. */
  sos?: { limit: number; windowMs: number };
}

export class RateLimiter {
  private state: RateLimitState = { windows: new Map() };

  private readonly limits: Record<RateEvent, { limit: number; windowMs: number }> = {
    messaging: RATE_LIMITS.messaging,
    sos: RATE_LIMITS.sos,
    registration: RATE_LIMITS.registration,
    http: { limit: 600, windowMs: 60000 },
    control: { limit: 300, windowMs: 60000 },
    connect: { limit: 60, windowMs: 60000 },
  };

  constructor(private readonly options: RateLimiterOptions = {}) {
    if (options.registration) {
      this.limits.registration = options.registration;
    }
    if (options.messaging) {
      this.limits.messaging = options.messaging;
    }
    if (options.sos) {
      this.limits.sos = options.sos;
    }
  }

  check(event: RateEvent, key: string): {
    allowed: boolean;
    retryAfterMs: number;
  } {
    const now = Date.now();
    // Prune expired keys; cap cardinality without evicting active limits.
    const windows = new Map([...this.state.windows].filter(([, times]) => (times.at(-1) ?? 0) > now - 60000));
    this.state = { windows };
    if (!windows.has(`${event}:${key}`) && windows.size >= 10000) return { allowed: false, retryAfterMs: 60000 };
    const { limit, windowMs } = this.limits[event];
    const decision = applyRateLimit(
      this.state,
      `${event}:${key}`,
      now,
      limit,
      windowMs,
    );
    this.state = decision.state;
    return { allowed: decision.allowed, retryAfterMs: decision.retryAfterMs };
  }
}

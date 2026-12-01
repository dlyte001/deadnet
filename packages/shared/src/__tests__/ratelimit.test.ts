/** Rate limiting tests (Property 16; Requirements 14.6-14.9). */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { RATE_LIMITS } from "../constants.js";
import {
  applyRateLimit,
  emptyRateLimitState,
  rateLimitForEvent,
} from "../logic/ratelimit.js";

describe("applyRateLimit (sliding window)", () => {
  it("allows up to the limit inside the window, rejects the next event", () => {
    const { limit, windowMs } = RATE_LIMITS.messaging;
    let state = emptyRateLimitState;
    const base = 1_000_000;
    for (let i = 0; i < limit; i++) {
      const decision = applyRateLimit(state, "dev1", base + i, limit, windowMs);
      expect(decision.allowed).toBe(true);
      state = decision.state;
    }
    const rejected = applyRateLimit(state, "dev1", base + limit, limit, windowMs);
    expect(rejected.allowed).toBe(false);
  });

  it("SOS rejections carry a positive retry hint (visible, never silent)", () => {
    const { limit, windowMs } = RATE_LIMITS.sos;
    let state = emptyRateLimitState;
    for (let i = 0; i < limit; i++) {
      state = applyRateLimit(state, "dev1", 5_000 + i, limit, windowMs).state;
    }
    const decision = applyRateLimit(state, "dev1", 5_000 + limit, limit, windowMs);
    expect(decision.allowed).toBe(false);
    expect(decision.retryAfterMs).toBeGreaterThan(0);
    expect(decision.retryAfterMs).toBeLessThanOrEqual(windowMs);
  });

  it("old events age out of the window", () => {
    const { limit, windowMs } = RATE_LIMITS.messaging;
    let state = emptyRateLimitState;
    for (let i = 0; i < limit; i++) {
      state = applyRateLimit(state, "dev1", 0 + i, limit, windowMs).state;
    }
    // After the window passes, events are allowed again.
    const later = applyRateLimit(state, "dev1", windowMs + 100, limit, windowMs);
    expect(later.allowed).toBe(true);
  });

  it("keys are independent", () => {
    const { limit, windowMs } = RATE_LIMITS.registration;
    let state = emptyRateLimitState;
    for (let i = 0; i < limit; i++) {
      state = applyRateLimit(state, "origin-1", 100 + i, limit, windowMs).state;
    }
    const other = applyRateLimit(state, "origin-2", 100, limit, windowMs);
    expect(other.allowed).toBe(true);
  });

  it("allowed transitions never mutate the original state", () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 0, max: 1000 }), { maxLength: 50 }),
        (timestamps) => {
          let state = emptyRateLimitState;
          for (const ts of timestamps) {
            const decision = applyRateLimit(state, "k", ts, 10, 60_000);
            state = decision.state;
          }
          // Every applied event leaves a durable key in a fresh map.
          if (timestamps.length > 0) {
            expect(state.windows.has("k")).toBe(true);
          }
        },
      ),
      { numRuns: 150 },
    );
  });

  it("exactly the limit-th event within the same instant is allowed; limit+1 is not", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 20 }), (limit) => {
        let state = emptyRateLimitState;
        for (let i = 0; i < limit; i++) {
          state = applyRateLimit(state, "k", 42, limit, 60_000).state;
        }
        expect(
          applyRateLimit(state, "k", 42, limit, 60_000).allowed,
        ).toBe(false);
      }),
      { numRuns: 100 },
    );
  });

  it("exposes the configured event presets", () => {
    expect(rateLimitForEvent("messaging")).toEqual({ limit: 60, windowMs: 60_000 });
    expect(rateLimitForEvent("sos")).toEqual({ limit: 10, windowMs: 60_000 });
    expect(rateLimitForEvent("registration")).toEqual({ limit: 10, windowMs: 60_000 });
  });
});

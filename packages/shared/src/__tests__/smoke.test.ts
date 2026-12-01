/** Shared package smoke tests (Phase 1 suite, updated for Phase 2 API). */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  APP_NAME,
  APP_TAGLINE,
  MESSAGE_STATUSES,
  PALETTE,
  SEVERITY_LEVELS,
} from "../index.js";

describe("shared package smoke tests", () => {
  it("exposes the app identity", () => {
    expect(APP_NAME).toBe("DEADNET");
    expect(APP_TAGLINE).toBe(
      "When the world goes offline, humanity stays connected.",
    );
  });

  it("exposes the approved command-centre palette", () => {
    expect(PALETTE).toEqual({
      background: "#0B0F14",
      surface: "#151C26",
      primary: "#FF7849",
      emergency: "#EF4444",
      connected: "#22C55E",
    });
  });

  it("keeps unknown separate from valid severity levels", () => {
    expect(SEVERITY_LEVELS).toEqual([
      "info",
      "warning",
      "critical",
      "life-threatening",
    ]);
    expect(SEVERITY_LEVELS).not.toContain("unknown");
  });

  it("message statuses include the full lifecycle", () => {
    expect([...MESSAGE_STATUSES].sort()).toEqual(
      ["delivered", "failed", "queued", "sent", "simulated"].sort(),
    );
  });

  it("palette hex values match the format #RRGGBB", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...(Object.values(PALETTE) as string[])),
        (hex) => {
          expect(hex).toMatch(/^#[0-9A-F]{6}$/);
        },
      ),
      { numRuns: 100 },
    );
  });
});

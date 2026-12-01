import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { PALETTE } from "../palette.js";

describe("DEADNET palette foundation", () => {
  it("carries the approved command-centre colours", () => {
    expect(PALETTE).toEqual({
      background: "#0B0F14",
      surface: "#151C26",
      primary: "#FF7849",
      emergency: "#EF4444",
      connected: "#22C55E",
    });
  });

  it("every palette value is a 6-digit hex colour", () => {
    fc.assert(
      fc.property(fc.constantFrom(...Object.values(PALETTE)), (hex) => {
        expect(hex).toMatch(/^#[0-9A-F]{6}$/);
      }),
      { numRuns: 100 },
    );
  });
});

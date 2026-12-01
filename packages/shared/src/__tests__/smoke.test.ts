import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { APP_NAME, APP_TAGLINE, PALETTE, isMessageStatus, type MessageStatus } from "../index.js";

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

  const statuses: MessageStatus[] = [
    "queued",
    "sent",
    "delivered",
    "failed",
    "simulated",
  ];

  it("recognises every valid message status", () => {
    for (const status of statuses) {
      expect(isMessageStatus(status)).toBe(true);
    }
  });

  it("rejects arbitrary strings as message statuses", () => {
    fc.assert(
      fc.property(fc.string().filter((s) => !statuses.includes(s as MessageStatus)), (s) => {
        expect(isMessageStatus(s)).toBe(false);
      }),
      { numRuns: 200 },
    );
  });

  it("palette hex values match the format #RRGGBB", () => {
    fc.assert(
      fc.property(fc.constantFrom(...Object.values(PALETTE)), (hex) => {
        expect(hex).toMatch(/^#[0-9A-F]{6}$/);
      }),
    );
  });
});

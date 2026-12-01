/** SOS ordering and acknowledgement tests (Property 17; Requirements 18.1-18.6). */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { hexIdArb } from "./generators.js";
import type { DeliveryRecord, SosBroadcast } from "../types.js";
import {
  orderSosBySequence,
  RenderedSosSet,
  splitAcknowledgements,
} from "../logic/sos.js";

const severityLevels = ["info", "warning", "critical", "life-threatening"] as const;

const broadcastArb = fc.record({
  id: hexIdArb,
  senderId: hexIdArb,
  senderUsername: fc.constant("survivor"),
  content: fc.string({ minLength: 1, maxLength: 60 }),
  severity: fc.constantFrom(...severityLevels),
  sequenceNumber: fc.integer({ min: 1, max: 5000 }),
  serverTimestamp: fc.constant("2026-01-01T00:00:01.000Z"),
  clientTimestamp: fc
    .integer({ min: 0, max: 1_000_000 })
    .map((n) => new Date(n).toISOString()),
  classification: fc.constant({
    severity: "unknown",
    category: "other",
    source: "none",
    requiresHumanReview: true,
    manualOverride: false,
  }),
  manualSeverity: fc.option(fc.constantFrom(...severityLevels), { nil: null }),
}) as fc.Arbitrary<SosBroadcast>;

describe("orderSosBySequence", () => {
  it("orders by ascending server sequence number, not client timestamps", () => {
    const broadcasts: SosBroadcast[] = [
      broadcast(3, "C-3", "2026-06-01T00:00:00.000Z"),
      broadcast(1, "C-1", "2026-01-01T00:00:00.000Z"),
      broadcast(2, "C-2", "2026-12-01T00:00:00.000Z"),
    ];
    const ordered = orderSosBySequence(broadcasts);
    expect(ordered.map((b) => b.sequenceNumber)).toEqual([1, 2, 3]);
  });

  it("removes duplicates by broadcast identifier", () => {
    fc.assert(
      fc.property(broadcastArb, fc.integer({ min: 2, max: 6 }), (broadcast, copies) => {
        const input = Array.from({ length: copies }, () => ({ ...broadcast }));
        const ordered = orderSosBySequence(input);
        expect(ordered).toHaveLength(1);
      }),
      { numRuns: 150 },
    );
  });

  it("arbitrary inputs are always ascending and lossless", () => {
    fc.assert(
      fc.property(fc.array(broadcastArb, { maxLength: 30 }), (broadcasts) => {
        const ordered = orderSosBySequence(broadcasts);
        for (let i = 1; i < ordered.length; i++) {
          expect(ordered[i]!.sequenceNumber).toBeGreaterThanOrEqual(
            ordered[i - 1]!.sequenceNumber,
          );
        }
        expect(new Set(ordered.map((b) => b.id)).size).toEqual(
          new Set(broadcasts.map((b) => b.id)).size,
        );
      }),
      { numRuns: 200 },
    );
  });
});

describe("splitAcknowledgements", () => {
  it("separates automatic device acks from human acks", () => {
    const records: DeliveryRecord[] = [
      record("m1", "device"),
      record("m2", "human"),
      record("m3", "device"),
      record("m4", "human"),
    ];
    const { device, human } = splitAcknowledgements(records);
    expect(device.map((r) => r.messageId)).toEqual(["m1", "m3"]);
    expect(human.map((r) => r.messageId)).toEqual(["m2", "m4"]);
  });

  it("never mixes kinds for arbitrary inputs", () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.constantFrom("device", "human").chain((kind) =>
            fc.record({
              messageId: fc.string({ minLength: 2, maxLength: 8 }),
              streamId: fc.constant("sos:global"),
              recipientId: fc.string({ minLength: 2, maxLength: 8 }),
              kind: fc.constant(kind as "device" | "human"),
              acknowledgedAt: fc.constant("2026-01-01T00:00:00.000Z"),
            }),
          ),
          { maxLength: 40 },
        ),
        (records) => {
          const { device, human } = splitAcknowledgements(records as DeliveryRecord[]);
          for (const r of device) expect(r.kind).toBe("device");
          for (const r of human) expect(r.kind).toBe("human");
          expect(device.length + human.length).toBe(records.length);
        },
      ),
      { numRuns: 150 },
    );
  });
});

describe("RenderedSosSet (exactly-once rendering)", () => {
  it("renders each broadcast exactly once", () => {
    const set = new RenderedSosSet();
    expect(set.markRendered("sos-1")).toBe(true);
    expect(set.markRendered("sos-1")).toBe(false);
    expect(set.markRendered("sos-1")).toBe(false);
    expect(set.markRendered("sos-2")).toBe(true);
    expect(set.has("sos-1")).toBe(true);
    expect(set.has("sos-3")).toBe(false);
  });

  it("arbitrary sequences render each identifier at most once", () => {
    fc.assert(
      fc.property(
        fc.array(fc.string({ minLength: 2, maxLength: 8 }), { maxLength: 50 }),
        (ids) => {
          const set = new RenderedSosSet();
          const firstTime = new Map<string, boolean>();
          for (const id of ids) {
            const first = set.markRendered(id);
            if (firstTime.has(id)) {
              expect(first).toBe(false);
            } else {
              expect(first).toBe(true);
              firstTime.set(id, true);
            }
          }
          expect(firstTime.size).toBe(new Set(ids).size);
        },
      ),
      { numRuns: 200 },
    );
  });
});

function broadcast(
  sequence: number,
  id: string,
  clientTimestamp: string,
): SosBroadcast {
  return {
    id,
    senderId: "abcdefgh12345678",
    senderUsername: "survivor",
    content: `sos ${id}`,
    severity: "critical",
    sequenceNumber: sequence,
    serverTimestamp: "2026-01-01T00:00:01.000Z",
    clientTimestamp,
    classification: {
      severity: "unknown",
      category: "other",
      source: "none",
      requiresHumanReview: true,
      manualOverride: false,
    },
    manualSeverity: null,
  };
}

function record(
  messageId: string,
  kind: "device" | "human",
): DeliveryRecord {
  return {
    messageId,
    streamId: "sos:global",
    recipientId: "dev-recipient",
    kind,
    acknowledgedAt: "2026-01-01T00:00:00.000Z",
  };
}

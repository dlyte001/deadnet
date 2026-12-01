/** Synchronization and cursor tests (Properties 2-4; Requirements 4.2, 8.3-8.6, 8.11, 8.12). */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Message } from "../types.js";
import {
  advanceCursor,
  boundByWatermark,
  findGaps,
  historyBaseline,
  LiveBuffer,
  mergeSyncAndLive,
  mergeSyncBatch,
  recomputeCursor,
} from "../logic/sync.js";
import { streamMessagesArb } from "./generators.js";

describe("advanceCursor (contiguous cursors)", () => {
  it("receiving 1, 2, 4 must not advance the cursor past 2", () => {
    expect(advanceCursor([1, 2, 4])).toBe(2);
    expect(advanceCursor([1, 2, 4, 5, 9])).toBe(2);
  });

  it("fills the gap to advance further", () => {
    expect(advanceCursor([1, 2, 3, 4])).toBe(4);
    expect(advanceCursor([1, 2, 4, 3])).toBe(4);
  });

  it("returns 0 for empty or sequence-1-missing inputs", () => {
    expect(advanceCursor([])).toBe(0);
    expect(advanceCursor([2, 3, 4])).toBe(0);
    expect(advanceCursor([3, 5, 7])).toBe(0);
  });

  it("ignores non-positive and non-integer values", () => {
    expect(advanceCursor([0, -1, 1.5, 1, 2])).toBe(2);
  });

  it("is monotone: adding sequences can only advance or hold the cursor", () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 1, max: 40 }), { maxLength: 40 }),
        fc.integer({ min: 1, max: 40 }),
        (sequences, extra) => {
          const before = advanceCursor(sequences);
          const after = advanceCursor([...sequences, extra]);
          expect(after).toBeGreaterThanOrEqual(before);
        },
      ),
      { numRuns: 200 },
    );
  });

  it("the cursor never exceeds the contiguous prefix for arbitrary inputs", () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 1, max: 30 }), { maxLength: 60 }),
        (sequences) => {
          const cursor = advanceCursor(sequences);
          for (let n = 1; n <= cursor; n++) {
            expect(sequences).toContain(n);
          }
          if (!sequences.includes(cursor + 1)) {
            expect(cursor).toBe(advanceCursor(sequences));
          }
        },
      ),
      { numRuns: 200 },
    );
  });
});

describe("findGaps", () => {
  it("detects the missing sequence after a gap", () => {
    expect(findGaps([1, 2, 4, 5])).toEqual([3]);
    expect(findGaps([1, 2, 4, 6])).toEqual([3, 5]);
  });

  it("no gaps for contiguous runs", () => {
    expect(findGaps([1, 2, 3])).toEqual([]);
    expect(findGaps([])).toEqual([]);
  });

  it("gaps always lie between the cursor and the maximum received", () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 1, max: 40 }), { maxLength: 40 }), (seqs) => {
        const unique = [...new Set(seqs)].sort((a, b) => a - b);
        const cursor = advanceCursor(unique);
        const max = unique.length > 0 ? unique[unique.length - 1]! : 0;
        const gaps = findGaps(unique);
        for (const gap of gaps) {
          expect(gap).toBeGreaterThan(cursor);
          expect(gap).toBeLessThanOrEqual(max);
          expect(unique).not.toContain(gap);
        }
      }),
      { numRuns: 200 },
    );
  });
});

describe("mergeSyncBatch (idempotent merging)", () => {
  it("merging the same batch twice yields the same history", () => {
    fc.assert(
      fc.property(streamMessagesArb("channel:general"), (batch) => {
        const once = mergeSyncBatch([], batch);
        const twice = mergeSyncBatch(once, batch);
        expect(twice.map((m) => m.id)).toEqual(once.map((m) => m.id));
      }),
      { numRuns: 150 },
    );
  });

  it("loses no distinct sequence numbers", () => {
    fc.assert(
      fc.property(
        streamMessagesArb("channel:general"),
        streamMessagesArb("channel:general"),
        (a, b) => {
          const merged = mergeSyncBatch(a, b);
          const expected = new Set(
            [...a, ...b].map((m) => m.sequenceNumber),
          );
          const actual = new Set(merged.map((m) => m.sequenceNumber));
          expect(actual).toEqual(expected);
        },
      ),
      { numRuns: 150 },
    );
  });

  it("returns messages sorted by ascending sequence", () => {
    fc.assert(
      fc.property(
        streamMessagesArb("channel:general"),
        streamMessagesArb("channel:general"),
        (a, b) => {
          const merged = mergeSyncBatch(a, b);
          const sequences = merged.map((m) => m.sequenceNumber!);
          expect(sequences).toEqual([...sequences].sort((x, y) => x - y));
        },
      ),
      { numRuns: 150 },
    );
  });
});

describe("LiveBuffer and mergeSyncAndLive", () => {
  it("buffers live messages without duplicates", () => {
    const buffer = new LiveBuffer();
    const m = liveMessage(5);
    buffer.add(m);
    buffer.add({ ...m });
    expect(buffer.size).toBe(1);
    const drained = buffer.drain();
    expect(drained).toHaveLength(1);
    expect(buffer.size).toBe(0);
  });

  it("live messages arriving during sync are merged, not skipped", () => {
    const history = [historyMessage(1), historyMessage(2)];
    const batch = [historyMessage(3), historyMessage(4)];
    const live = [liveMessage(5), liveMessage(6)];
    const merged = mergeSyncAndLive(history, batch, live);
    expect(merged.map((m) => m.sequenceNumber)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("merging is idempotent across repeated live delivery", () => {
    fc.assert(
      fc.property(streamMessagesArb("channel:general"), (batch) => {
        const live = batch.map((m) => ({ ...m, id: `live-${m.id}` }));
        const once = mergeSyncAndLive([], batch, live);
        const twice = mergeSyncAndLive(once, batch, live);
        expect(twice).toEqual(once);
      }),
      { numRuns: 150 },
    );
  });
});

describe("watermark bounding", () => {
  it("excludes messages above the watermark from a sync batch", () => {
    const batch = [historyMessage(1), historyMessage(2), historyMessage(3)];
    const bounded = boundByWatermark(batch, {
      streamId: "channel:general",
      watermark: 2,
    });
    expect(bounded.map((m) => m.sequenceNumber)).toEqual([1, 2]);
  });

  it("keeps messages with no server sequence (queued offline drafts)", () => {
    const draft: Message = { ...historyMessage(1), sequenceNumber: null, id: "draft-1" };
    const bounded = boundByWatermark([draft], {
      streamId: "channel:general",
      watermark: 0,
    });
    expect(bounded).toHaveLength(1);
  });
});

describe("historyBaseline and recomputeCursor", () => {
  it("baseline is the clamped join watermark", () => {
    expect(historyBaseline(0)).toBe(0);
    expect(historyBaseline(17)).toBe(17);
    expect(historyBaseline(-5)).toBe(0);
  });

  it("recomputeCursor derives the contiguous cursor from history", () => {
    const history = [historyMessage(1), historyMessage(2), historyMessage(4)];
    expect(recomputeCursor(history, "channel:general")).toBe(2);
  });
});

function historyMessage(sequence: number): Message {
  return {
    id: `hist-${String(sequence).padStart(4, "0")}`,
    streamId: "channel:general",
    kind: "channel",
    senderId: "device0001",
    senderUsername: "alice",
    content: `history ${sequence}`,
    status: "sent",
    sequenceNumber: sequence,
    clientTimestamp: "2026-01-01T00:00:00.000Z",
    serverTimestamp: "2026-01-01T00:00:01.000Z",
    severity: "info",
  };
}

function liveMessage(sequence: number): Message {
  return {
    ...historyMessage(sequence),
    id: `live-${String(sequence).padStart(4, "0")}`,
    content: `live ${sequence}`,
  };
}

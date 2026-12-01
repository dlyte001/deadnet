/** Deduplication tests (Properties 1; Requirements 8.4, 8.5, 8.8, 14.5, 18.5). */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Message } from "../types.js";
import {
  dedupeMessages,
  isConflictingMessage,
  mergeHistories,
  mergeMessageBatches,
} from "../logic/dedupe.js";
import { messageArb } from "./generators.js";

describe("dedupeMessages", () => {
  it("removes no messages when identifiers are unique", () => {
    fc.assert(
      fc.property(fc.uniqueArray(messageArb, { selector: (m) => m.id }), (messages) => {
        expect(dedupeMessages(messages)).toHaveLength(messages.length);
      }),
      { numRuns: 150 },
    );
  });

  it("never emits more messages than the input", () => {
    fc.assert(
      fc.property(fc.array(messageArb, { maxLength: 50 }), (messages) => {
        const result = dedupeMessages(messages);
        expect(result.length).toBeLessThanOrEqual(messages.length);
        expect(new Set(result.map((m) => m.id)).size).toBe(result.length);
      }),
      { numRuns: 150 },
    );
  });

  it("every identifier in the input appears exactly once in the output", () => {
    fc.assert(
      fc.property(fc.array(messageArb, { maxLength: 50 }), (messages) => {
        const result = dedupeMessages(messages);
        const inputIds = new Set(messages.map((m) => m.id));
        const outputIds = new Set(result.map((m) => m.id));
        expect(outputIds).toEqual(inputIds);
      }),
      { numRuns: 150 },
    );
  });

  it("preserves valid message content of the retained instance", () => {
    fc.assert(
      fc.property(messageArb, fc.integer({ min: 2, max: 10 }), (message, copies) => {
        const input = Array.from({ length: copies }, () => ({ ...message }));
        const result = dedupeMessages(input);
        expect(result).toHaveLength(1);
        expect(result[0]!.content).toBe(message.content);
      }),
      { numRuns: 150 },
    );
  });

  it("keeps the FIRST occurrence when duplicates appear", () => {
    const a: Message = {
      ...messageBase(),
      id: "same-id",
      content: "first",
    };
    const b = { ...a, content: "second" };
    expect(dedupeMessages([a, b])[0]!.content).toBe("first");
  });
});

describe("mergeHistories / mergeMessageBatches", () => {
  it("is idempotent: merge(merge(a,b),c) equals merge(a,merge(b,c))", () => {
    fc.assert(
      fc.property(
        fc.array(messageArb, { maxLength: 20 }),
        fc.array(messageArb, { maxLength: 20 }),
        fc.array(messageArb, { maxLength: 20 }),
        (a, b, c) => {
          const left = mergeHistories(mergeHistories(a, b), c);
          const right = mergeHistories(a, mergeHistories(b, c));
          expect(new Set(left.map((m) => m.id))).toEqual(
            new Set(right.map((m) => m.id)),
          );
        },
      ),
      { numRuns: 120 },
    );
  });

  it("loses no identifiers across any number of batches", () => {
    fc.assert(
      fc.property(
        fc.array(fc.array(messageArb, { maxLength: 15 }), { maxLength: 5 }),
        (batches) => {
          const expected = new Set(batches.flat().map((m) => m.id));
          const result = mergeMessageBatches(batches);
          expect(new Set(result.map((m) => m.id))).toEqual(expected);
        },
      ),
      { numRuns: 120 },
    );
  });

  it("merge with an empty list is the identity", () => {
    fc.assert(
      fc.property(fc.array(messageArb, { maxLength: 20 }), (a) => {
        expect(mergeHistories(a, []).map((m) => m.id)).toEqual(a.map((m) => m.id));
      }),
      { numRuns: 120 },
    );
  });
});

describe("isConflictingMessage", () => {
  it("flags same identifier with a different sender as a conflict", () => {
    const existing = { ...messageBase(), id: "shared-id", senderId: "aaaa" };
    expect(
      isConflictingMessage(existing as Message, {
        ...(existing as Message),
        senderId: "bbbb",
      }),
    ).toBe(true);
  });

  it("flags same identifier with different content as a conflict", () => {
    const existing = { ...messageBase(), id: "shared-id", content: "one" };
    expect(
      isConflictingMessage(existing as Message, {
        ...(existing as Message),
        content: "two",
      }),
    ).toBe(true);
  });

  it("accepts a genuine idempotent resubmission of the same message", () => {
    const existing = { ...messageBase(), id: "shared-id" };
    expect(isConflictingMessage(existing as Message, existing as Message)).toBe(
      false,
    );
  });

  it("never conflicts across different identifiers", () => {
    fc.assert(
      fc.property(messageArb, messageArb, (a, b) => {
        fc.pre(a.id !== b.id);
        expect(isConflictingMessage(a, b)).toBe(false);
      }),
      { numRuns: 150 },
    );
  });
});

function messageBase(): Partial<Message> {
  return {
    id: "abcdefgh12345678",
    streamId: "channel:general",
    kind: "channel",
    senderId: "device0001",
    senderUsername: "alice",
    content: "hi",
    status: "sent",
    sequenceNumber: 1,
    clientTimestamp: "2026-01-01T00:00:00.000Z",
    serverTimestamp: "2026-01-01T00:00:01.000Z",
    severity: "info",
  };
}

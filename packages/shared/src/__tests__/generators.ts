/** Shared fast-check generators for the shared-core test suite. */
import fc from "fast-check";
import type { Message, MessageKind, MessageStatus, SeverityLevel } from "../types.js";

const severityLevels: SeverityLevel[] = [
  "info",
  "warning",
  "critical",
  "life-threatening",
];

const statuses: MessageStatus[] = ["queued", "sent", "delivered", "failed", "simulated"];
const kinds: MessageKind[] = ["channel", "dm", "sos"];

/** Hex identifier of at least 8 characters. */
export const hexIdArb = fc
  .integer({ min: 1, max: Number.MAX_SAFE_INTEGER })
  .map((n) => n.toString(16).padStart(14, "0"));

export const deviceIdArb = hexIdArb;

export const contentArb = fc
  .string({ minLength: 1, maxLength: 200 })
  .filter((s) => s.trim().length > 0);

export const messageArb = fc
  .record({
    id: deviceIdArb,
    streamId: fc.constantFrom("channel:general", "sos:global", "dm:aaaa:bbbb"),
    kind: fc.constantFrom(...kinds),
    senderId: deviceIdArb,
    senderUsername: fc.string({ minLength: 1, maxLength: 12 }),
    content: contentArb,
    status: fc.constantFrom(...statuses),
    sequenceNumber: fc.option(fc.integer({ min: 1, max: 500 }), {
      nil: null,
    }),
    clientTimestamp: fc.constant("2026-01-01T00:00:00.000Z"),
    serverTimestamp: fc.option(fc.constant("2026-01-01T00:00:01.000Z"), {
      nil: null,
    }),
    severity: fc.constantFrom(...severityLevels, "unknown"),
  })
  .map((r) => r as Message);

/** Messages restricted to a single stream with dense or gapped sequences. */
export function streamMessagesArb(streamId: string) {
  return fc
    .array(fc.integer({ min: 1, max: 60 }), { maxLength: 60 })
    .chain((sequences) =>
      fc.constant(
        [...new Set(sequences)].sort((a, b) => a - b).map<Message>((sequence) => ({
          id: `msg-${streamId}-${String(sequence).padStart(4, "0")}`,
          streamId,
          kind: "channel",
          senderId: "device12345",
          senderUsername: "alice",
          content: `m${sequence}`,
          status: "sent",
          sequenceNumber: sequence,
          clientTimestamp: "2026-01-01T00:00:00.000Z",
          serverTimestamp: "2026-01-01T00:00:01.000Z",
          severity: "info",
        })),
      ),
    );
}

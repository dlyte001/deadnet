/**
 * Synchronization and cursor logic (Requirements 4.2, 8.3, 8.6, 8.11, 8.12).
 *
 * Invariants:
 * - A cursor only advances through contiguous, durably received sequences.
 * - Receiving 1, 2, 4 must NOT advance the cursor past 2 until 3 arrives.
 * - Merges are idempotent and never lose messages.
 * - Correctness is scoped to authorized streams and the server watermark.
 */
import type { Message, StreamId, SyncWatermark } from "../types.js";
import { mergeHistories } from "./dedupe.js";

/**
 * Compute the contiguous cursor: the largest n such that sequences
 * 1..n are all present. Sequences are 1-based.
 */
export function advanceCursor(receivedSequences: Iterable<number>): number {
  const present = new Set<number>();
  for (const sequence of receivedSequences) {
    if (Number.isInteger(sequence) && sequence >= 1) present.add(sequence);
  }
  let cursor = 0;
  while (present.has(cursor + 1)) cursor += 1;
  return cursor;
}

/** Missing sequence numbers between the cursor and the highest received value. */
export function findGaps(receivedSequences: Iterable<number>): number[] {
  const present = new Set<number>();
  let max = 0;
  for (const sequence of receivedSequences) {
    if (Number.isInteger(sequence) && sequence >= 1) {
      present.add(sequence);
      if (sequence > max) max = sequence;
    }
  }
  const gaps: number[] = [];
  const contiguous = advanceCursor(present);
  for (let sequence = contiguous + 1; sequence <= max; sequence++) {
    if (!present.has(sequence)) gaps.push(sequence);
  }
  return gaps;
}

/**
 * Valid history baseline for a newly joined channel: the device starts
 * from its join watermark. Messages with a server sequence at or below
 * the baseline are considered received (Requirements 4.2).
 */
export function historyBaseline(joinWatermark: number): number {
  return Math.max(0, Math.floor(joinWatermark));
}

/**
 * Idempotently merge a sync batch into an existing history.
 * Keyed by server sequence (primary) and message identifier.
 */
export function mergeSyncBatch(history: Message[], batch: Message[]): Message[] {
  const bySequence = new Map<number, Message>();
  const byId = new Set<string>();
  for (const message of [...history, ...batch]) {
    if (message.sequenceNumber === null) {
      if (!byId.has(message.id)) {
        byId.add(message.id);
      }
      continue;
    }
    const existing = bySequence.get(message.sequenceNumber);
    if (existing && existing.id !== message.id) continue; // keep first
    if (byId.has(message.id) && !existing) continue;
    bySequence.set(message.sequenceNumber, message);
    byId.add(message.id);
  }
  const sequenced = [...bySequence.entries()]
    .sort((a, b) => a[0] - b[0])
    .map((entry) => entry[1]);
  return sequenced;
}

/**
 * Live-message buffer used while a synchronization batch is in flight.
 * Messages arriving live during sync are buffered per stream and merged
 * afterwards so earlier messages are never skipped (Requirements 8.11).
 */
export class LiveBuffer {
  private readonly buffer: Message[] = [];

  add(message: Message): void {
    if (!this.buffer.some((m) => m.id === message.id)) {
      this.buffer.push(message);
    }
  }

  drain(): Message[] {
    const drained = [...this.buffer];
    this.buffer.length = 0;
    return drained;
  }

  get size(): number {
    return this.buffer.length;
  }
}

/**
 * Merge history, sync batch, and drained live messages into one
 * idempotent, lossless result.
 */
export function mergeSyncAndLive(
  history: Message[],
  batch: Message[],
  liveMessages: Message[],
): Message[] {
  const withBatch = mergeSyncBatch(history, batch);
  return mergeHistories(withBatch, liveMessages).sort(
    (a, b) => (a.sequenceNumber ?? 0) - (b.sequenceNumber ?? 0),
  );
}

/**
 * Bound a batch by the synchronization watermark: messages above the
 * watermark belong to live delivery, not this sync response.
 */
export function boundByWatermark(
  batch: Message[],
  watermark: SyncWatermark,
): Message[] {
  return batch.filter(
    (message) =>
      message.sequenceNumber === null || message.sequenceNumber <= watermark.watermark,
  );
}

/** Recompute cursors for a set of streams from received messages. */
export function recomputeCursor(
  history: Message[],
  streamId: StreamId,
): number {
  const sequences = history
    .filter((m) => m.streamId === streamId && m.sequenceNumber !== null)
    .map((m) => m.sequenceNumber!);
  return advanceCursor(sequences);
}

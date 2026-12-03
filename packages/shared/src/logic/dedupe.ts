/**
 * Message deduplication (Requirements 8.4, 8.5, 8.8, 14.5, 18.5).
 * Pure functions usable by both the client and the broker.
 */
import type { Message } from "../types.js";

/**
 * Remove duplicate messages by identifier, keeping the first occurrence.
 * The first occurrence must already carry valid content (validated upstream),
 * so deduplication never alters message content.
 */
export function dedupeMessages(messages: readonly Message[]): Message[] {
  const seen = new Set<string>();
  const out: Message[] = [];
  for (const message of messages) {
    if (seen.has(message.id)) continue;
    seen.add(message.id);
    out.push(message);
  }
  return out;
}

/**
 * True when an incoming message conflicts with an existing message that
 * already used the same identifier: different sender or different content.
 * The server rejects conflicting identifier reuse with ID_CONFLICT
 * (Requirements 8.13, 14.5).
 */
export function isConflictingMessage(
  existing: Message,
  incoming: Pick<
    Message,
    "id" | "senderId" | "content" | "streamId" | "kind" | "severity"
  >,
): boolean {
  return (
    existing.id === incoming.id &&
    (existing.senderId !== incoming.senderId ||
      existing.content !== incoming.content ||
      existing.streamId !== incoming.streamId ||
      existing.kind !== incoming.kind ||
      existing.severity !== incoming.severity)
  );
}

/**
 * Idempotently merge two message histories without duplicates.
 * Messages from `base` win on identifier collision.
 */
export function mergeHistories(base: Message[], incoming: Message[]): Message[] {
  const out: Message[] = [];
  const seen = new Set<string>(base.map((m) => m.id));
  for (const message of base) out.push(message);
  for (const message of incoming) {
    if (seen.has(message.id)) continue;
    seen.add(message.id);
    out.push(message);
  }
  return out;
}

/**
 * Merge batches of messages, keeping one representative instance per
 * identifier and preserving every distinct identifier across all batches.
 */
export function mergeMessageBatches(batches: readonly (readonly Message[])[]): Message[] {
  let result: Message[] = [];
  for (const batch of batches) {
    result = mergeHistories(result, [...batch]);
  }
  return result;
}

/** Merge durable device receipts without regressing a later count on stale delivery. */
export function mergeDeliveryState(previous: Message | undefined, incoming: Message): Message {
  if (!previous) return incoming;
  const merged = { ...previous, ...incoming };
  if (previous.deliveredCount !== undefined || incoming.deliveredCount !== undefined) {
    merged.deliveredCount = Math.max(previous.deliveredCount ?? 0, incoming.deliveredCount ?? 0);
  }
  if (previous.status === "delivered" || (merged.deliveredCount ?? 0) > 0) merged.status = "delivered";
  return merged;
}

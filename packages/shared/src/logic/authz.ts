/**
 * Stream authorization predicates (Requirements 5.1, 5.2, 8.3, 8.12).
 * Server-side enforcement happens in Phase 3.
 */
import { parseStreamId, SOS_GLOBAL_STREAM } from "../streams.js";
import type { StreamId } from "../types.js";

/** Set of channel IDs the device is a member of. */
export interface AuthorizationContext {
  deviceId: string;
  channelMemberships: ReadonlySet<string>;
  /** All devices authorized to participate in DM streams the device belongs to. */
  dmPartners: ReadonlySet<string>;
}

/**
 * Direct-message participation check: the device must be one of the
 * two sorted participants encoded in the stream identifier.
 */
export function isDmParticipant(deviceId: string, streamId: StreamId): boolean {
  const ref = parseStreamId(streamId);
  if (!ref || ref.kind !== "dm" || !ref.participants) return false;
  const [a, b] = ref.participants;
  return deviceId === a || deviceId === b;
}

/**
 * Stream authorization predicate: can the device access the stream?
 * - sos:global is readable by every authenticated device.
 * - channel streams require membership.
 * - dm streams require participation.
 */
export function canAccessStream(
  ctx: AuthorizationContext,
  streamId: StreamId,
): boolean {
  if (streamId === SOS_GLOBAL_STREAM) return true;
  const ref = parseStreamId(streamId);
  if (!ref) return false;
  switch (ref.kind) {
    case "channel":
      return ref.channelId !== null && ctx.channelMemberships.has(ref.channelId);
    case "dm":
      return isDmParticipant(ctx.deviceId, streamId);
    case "sos":
      return true;
  }
}

/**
 * Filter a message batch down to the streams a device is authorized to
 * read. Used by synchronization so gap recovery never leaks unauthorized
 * messages (Requirements 8.3, 8.12).
 */
export function filterAuthorizedStreams(
  ctx: AuthorizationContext,
  streamIds: Iterable<StreamId>,
): StreamId[] {
  const out: StreamId[] = [];
  for (const streamId of streamIds) {
    if (canAccessStream(ctx, streamId)) out.push(streamId);
  }
  return out;
}

/**
 * Canonical stream identifiers (Requirements 3.1, 4.2, 18.1).
 *
 * Grammar:
 *   channel:{channelId}
 *   dm:{sortedDeviceIdA}:{sortedDeviceIdB}   (lexicographically sorted)
 *   sos:global
 */
import type { StreamId, StreamKind, StreamRef } from "./types.js";

export const SOS_GLOBAL_STREAM = "sos:global" as StreamId;

export function channelStreamId(channelId: string): StreamId {
  return `channel:${channelId}`;
}

export function dmStreamId(deviceA: string, deviceB: string): StreamId {
  const [a, b] = deviceA <= deviceB ? [deviceA, deviceB] : [deviceB, deviceA];
  return `dm:${a}:${b}`;
}

export function sosStreamId(): StreamId {
  return SOS_GLOBAL_STREAM;
}

/** Canonical constructor for any stream kind. */
export function streamIdFor(
  kind: "channel",
  channelId: string,
): StreamId;
export function streamIdFor(
  kind: "dm",
  participants: [string, string],
): StreamId;
export function streamIdFor(
  kind: "sos",
): StreamId;
export function streamIdFor(
  kind: StreamKind,
  arg?: string | [string, string],
): StreamId {
  switch (kind) {
    case "channel": {
      if (typeof arg !== "string") {
        throw new TypeError("channel stream requires a channelId string");
      }
      return channelStreamId(arg);
    }
    case "dm": {
      if (!Array.isArray(arg) || arg.length !== 2) {
        throw new TypeError("dm stream requires a participant pair");
      }
      return dmStreamId(arg[0]!, arg[1]!);
    }
    case "sos":
      return sosStreamId();
  }
}

/** Parse a stream identifier into its structured parts. Returns null when malformed. */
export function parseStreamId(streamId: StreamId): StreamRef | null {
  if (streamId === SOS_GLOBAL_STREAM) {
    return { kind: "sos", channelId: null, participants: null };
  }
  if (streamId.startsWith("channel:")) {
    const channelId = streamId.slice("channel:".length);
    if (channelId.length === 0) return null;
    return { kind: "channel", channelId, participants: null };
  }
  if (streamId.startsWith("dm:")) {
    const rest = streamId.slice("dm:".length);
    const parts = rest.split(":");
    if (parts.length !== 2 || parts[0]!.length === 0 || parts[1]!.length === 0) {
      return null;
    }
    if (parts[0]! > parts[1]!) return null; // participants must be sorted
    return { kind: "dm", channelId: null, participants: [parts[0]!, parts[1]!] };
  }
  return null;
}

export function isSosStream(streamId: StreamId): boolean {
  return streamId === SOS_GLOBAL_STREAM;
}

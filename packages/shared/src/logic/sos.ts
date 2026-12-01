/**
 * SOS ordering and acknowledgement separation (Requirements 3.7, 18.1-18.6).
 *
 * Ordering uses SERVER sequence numbers; untrusted device timestamps are
 * never used for alert ordering. Automatic device delivery acknowledgements
 * and explicit human acknowledgements are distinct kinds.
 */
import type { DeliveryRecord, SosBroadcast } from "../types.js";

/**
 * Deterministically order SOS broadcasts by ascending server sequence
 * number, removing duplicates by broadcast identifier. Stable with
 * respect to input order for equal sequences (should not occur).
 */
export function orderSosBySequence(
  broadcasts: readonly SosBroadcast[],
): SosBroadcast[] {
  const seen = new Set<string>();
  const unique: SosBroadcast[] = [];
  for (const broadcast of broadcasts) {
    if (seen.has(broadcast.id)) continue;
    seen.add(broadcast.id);
    unique.push(broadcast);
  }
  return unique.sort((a, b) => a.sequenceNumber - b.sequenceNumber);
}

/**
 * Split delivery records into automatic device acknowledgements and
 * explicit human acknowledgements of SOS alerts (Requirements 3.7).
 */
export function splitAcknowledgements(records: readonly DeliveryRecord[]): {
  device: DeliveryRecord[];
  human: DeliveryRecord[];
} {
  const device: DeliveryRecord[] = [];
  const human: DeliveryRecord[] = [];
  for (const record of records) {
    if (record.kind === "device") device.push(record);
    else human.push(record);
  }
  return { device, human };
}

/**
 * Exactly-once rendering set: identifiers already rendered on this device.
 * Deterministic membership test used to guarantee no alert is rendered
 * twice (Requirements 18.5).
 */
export class RenderedSosSet {
  private readonly rendered = new Set<string>();

  /** Returns true if the broadcast had NOT been rendered before. */
  markRendered(broadcastId: string): boolean {
    if (this.rendered.has(broadcastId)) return false;
    this.rendered.add(broadcastId);
    return true;
  }

  has(broadcastId: string): boolean {
    return this.rendered.has(broadcastId);
  }
}

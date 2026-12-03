/** Durable receive path shared by live delivery and bounded synchronization. */
import { advanceCursor, mergeSyncBatch, mergeDeliveryState, type Message } from "@deadnet/shared";
import type { Socket } from "socket.io-client";
import { pendingAckKey, type DeadnetDB } from "./db.js";
import { emitWithAck, type SyncResponse } from "./socket.js";

export async function persistMessages(db: DeadnetDB, batch: Message[], deviceId: string): Promise<Message[]> {
  const tx = db.transaction(["messages", "cursors", "pending_acks"], "readwrite");
  const store = tx.objectStore("messages");
  const streams = new Set(batch.map((m) => m.streamId));
  const committed: Message[] = [];
  for (const streamId of streams) {
    const history = await store.index("by-stream").getAll(streamId);
    const incoming = batch.filter((m) => m.streamId === streamId);
    const merged = mergeSyncBatch(history, incoming);
    for (const message of merged) {
      const previous = history.find((m) => m.id === message.id);
      const value = mergeDeliveryState(previous, message);
      await store.put(value);
      if (incoming.some((m) => m.id === value.id)) committed.push(value);
      if (incoming.some((m) => m.id === value.id) && value.senderId !== deviceId && value.receiptRequired !== false) {
        const key = pendingAckKey(value.id, deviceId);
        await tx.objectStore("pending_acks").put({ key, messageId: value.id, streamId, deviceId, createdAt: Date.now() });
      }
    }
    const old = await tx.objectStore("cursors").get(streamId);
    await tx.objectStore("cursors").put({ streamId, cursor: Math.max(old?.cursor ?? 0, advanceCursor(merged.map((m) => m.sequenceNumber!))) });
  }
  await tx.done;
  return committed;
}

export class SyncClient {
  private liveBuffer = new Map<string, Map<number | string, Message>>();
  private flight: Promise<void> | null = null;
  constructor(private db: DeadnetDB, private socket: Socket, private deviceId: string, private onMessages: (messages: Message[]) => void | Promise<void>) {}
  isSyncing(): boolean { return this.flight !== null; }
  bufferLive(streamId: string, message: Message): void {
    const stream = this.liveBuffer.get(streamId) ?? new Map<number | string, Message>();
    stream.set(message.sequenceNumber ?? message.id, message);
    this.liveBuffer.set(streamId, stream);
  }
  synchronize(): Promise<void> {
    if (this.flight) return this.flight;
    this.flight = this.run().finally(() => { this.flight = null; });
    return this.flight;
  }
  private async receive(messages: Message[]): Promise<void> {
    const committed = await persistMessages(this.db, messages, this.deviceId);
    await this.onMessages(committed);
  }
  private async run(): Promise<void> {
    try {
      const records = await this.db.getAll("cursors");
      const cursors = new Map(records.map((r) => [r.streamId, r.cursor]));
      cursors.set("sos:global", cursors.get("sos:global") ?? 0);
      const first = await emitWithAck<SyncResponse>(this.socket, "sync:request", { streams: [...cursors].map(([streamId, cursor]) => ({ streamId, cursor })) });
      if (!first.streams) throw new Error("Synchronization rejected by server");
      const targets = new Map(first.discover.map((s) => [s.streamId, s.watermark]));
      for (const result of first.streams) if (result.authorized) {
        const repaired: Message[] = [];
        const tx = this.db.transaction("messages", "readwrite");
        for (const status of result.statuses ?? []) {
          const previous = await tx.store.get(status.id);
          if (previous && previous.senderId === this.deviceId && previous.streamId === result.streamId) {
            const updated = mergeDeliveryState(previous, { ...previous, ...status });
            await tx.store.put(updated); repaired.push(updated);
          }
        }
        await tx.done;
        if (repaired.length) await this.onMessages(repaired);
        targets.set(result.streamId, result.watermark);
        await this.receive(result.messages.filter((m) => m.sequenceNumber! <= result.watermark));
      }
      for (const [streamId, watermark] of targets) {
        let cursor = (await this.db.get("cursors", streamId))?.cursor ?? 0;
        while (cursor < watermark) {
          const response = await emitWithAck<SyncResponse>(this.socket, "sync:request", { streams: [{ streamId, cursor }] });
          const result = response.streams?.[0];
          if (!result?.authorized) break;
          await this.receive(result.messages.filter((m) => m.sequenceNumber! <= watermark));
          const next = (await this.db.get("cursors", streamId))?.cursor ?? 0;
          if (next <= cursor) throw new Error(`Synchronization gap in ${streamId}; retrying on next connection`);
          cursor = next;
        }
      }
    } finally {
      // Drain until empty: arrivals during asynchronous persistence join the next drain.
      while (this.liveBuffer.size) {
        const live = [...this.liveBuffer.values()].flatMap((stream) => [...stream.values()]);
        this.liveBuffer = new Map();
        await this.receive(live);
      }
    }
  }
}

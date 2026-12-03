/**
 * Universal persistent outbox (Requirements 3.4-3.6, 7.5, 8.5, 8.9, 8.10).
 *
 * EVERY outgoing message or SOS broadcast is persisted to IndexedDB as
 * `queued` BEFORE any transmission attempt — including messages composed
 * while connected. Entries leave the outbox only after a confirmed durable
 * server acknowledgement, or move to `failed` on permanent rejection.
 */
import { MessageSubmissionSchema, SosSubmissionSchema, mergeDeliveryState, type Message } from "@deadnet/shared";
import type { Socket } from "socket.io-client";
import { emitWithAck } from "./socket.js";
import {
  pendingAckKey,
  type DeadnetDB,
  type OutboxEntry,
} from "./db.js";
import { uuidv4 } from "./uuid.js";



export interface OutboxCallbacks {
  onQueued: (entry: OutboxEntry) => void;
  onSent: (entry: OutboxEntry, sequence: number, serverTimestamp: string, counts?: { deliveredCount: number; recipientCount: number }) => void | Promise<void>;
  onFailed: (entry: OutboxEntry, error: string) => void;
}

export interface ComposeInput {
  streamId: string;
  kind: "channel" | "dm" | "sos";
  content: string;
  severity: string;
  sos?: OutboxEntry["sos"];
  id?: string;
}

export class OutboxEngine {
  private flushing = false;


  constructor(
    private readonly db: DeadnetDB,
    private readonly callbacks: OutboxCallbacks,
  ) {}

  /**
   * Compose a message: durable `queued` entry FIRST, transmission SECOND.
   * Returns the persisted outbox entry.
   */
  async compose(input: ComposeInput): Promise<OutboxEntry> {
    const schema = input.kind === "sos" ? SosSubmissionSchema : MessageSubmissionSchema;
    const common = { id: input.id ?? uuidv4(), content: input.content, severity: input.severity, clientTimestamp: new Date().toISOString() };
    const validation = schema.safeParse(input.kind === "sos" ? { ...common, manualSeverity: input.sos?.manualSeverity ?? null, manualOverride: input.sos?.manualOverride ?? false } : { ...common, streamId: input.streamId, kind: input.kind });
    if (!validation.success) throw new Error(validation.error.issues[0]?.message ?? "Invalid message");
    const tx = this.db.transaction(["outbox", "meta"], "readwrite");
    const previous = Number(await tx.objectStore("meta").get("queueOrder") ?? 0);
    const queueOrder = previous + 1;
    await tx.objectStore("meta").put(queueOrder, "queueOrder");
    const entry: OutboxEntry = {
      id: input.id ?? uuidv4(),
      streamId: input.streamId,
      kind: input.kind,
      content: input.content,
      severity: input.severity,
      clientTimestamp: new Date().toISOString(),
      queueOrder,
      createdAt: Date.now(),
      attempts: 0,
      lastError: null,
      state: "queued",
      sos: input.sos,
    };
    // Persist BEFORE transmission (universal outbox, Requirement 7.5).
    await tx.objectStore("outbox").put(entry);
    await tx.done;
    this.callbacks.onQueued(entry);
    return entry;
  }

  /** Flush all queued entries in composition order. */
  async flush(socket: Socket, deviceId: string): Promise<void> {
    if (this.flushing) return;
    this.flushing = true;
    try {
      const queued = (await this.db.getAllFromIndex("outbox", "by-order")).filter(
        (entry) => entry.state === "queued",
      );
      for (const entry of queued) {
        if (!socket.connected) break; // stop on disconnect; entries stay queued
        await this.submitOne(socket, deviceId, entry);
        const remaining = await this.db.get("outbox", entry.id);
        if (remaining?.state === "queued") break;
      }
    } finally {
      this.flushing = false;
    }
  }

  private async submitOne(
    socket: Socket,
    _deviceId: string,
    entry: OutboxEntry,
  ): Promise<void> {
    entry.attempts += 1;
    try {
      const response =
        entry.kind === "sos"
          ? await emitWithAck<{
              id: string; status: string; sequenceNumber: number; deliveredCount?: number; recipientCount?: number;
              serverTimestamp: string; duplicate?: boolean;
              error?: { code: string; message: string };
            }>(socket, "sos:submit", {
            id: entry.id,
            content: entry.content,
            severity: entry.severity,
            manualSeverity: entry.sos?.manualSeverity ?? null,
            suggestedSeverity: entry.sos?.suggestedSeverity,
            manualOverride: entry.sos?.manualOverride ?? false,
            clientTimestamp: entry.clientTimestamp,
          })
          : await emitWithAck<{
              id: string; status: string; sequenceNumber: number; deliveredCount?: number; recipientCount?: number;
              serverTimestamp: string; duplicate?: boolean;
              error?: { code: string; message: string };
            }>(socket, "message:submit", {
            id: entry.id,
            streamId: entry.streamId,
            kind: entry.kind,
            content: entry.content,
            clientTimestamp: entry.clientTimestamp,
            severity: entry.severity,
          });

      if (response.error) {
        await this.handleRejection(entry, response.error.code, response.error.message);
        return;
      }
      if (response.status === "sent") {
        // Durable server acknowledgement received — safe to remove.
        const identity = await this.db.get("identity", "device");
        const message: Message = { ...entry, senderId: _deviceId, senderUsername: identity?.username ?? "You", status: "sent", sequenceNumber: response.sequenceNumber, serverTimestamp: response.serverTimestamp, deliveredCount: response.deliveredCount, recipientCount: response.recipientCount, severity: entry.severity as Message["severity"] };
        const tx = this.db.transaction(["messages", "outbox"], "readwrite");
        const previous = await tx.objectStore("messages").get(entry.id);
        await tx.objectStore("messages").put(mergeDeliveryState(previous, message));
        await tx.objectStore("outbox").delete(entry.id);
        await tx.done;
        await this.callbacks.onSent(entry, response.sequenceNumber ?? 0, response.serverTimestamp ?? new Date().toISOString(), { deliveredCount: response.deliveredCount ?? 0, recipientCount: response.recipientCount ?? 0 });
      }
    } catch (err) {
      // No ack (disconnect, timeout): entry stays queued for the next flush.
      entry.lastError = (err as Error).message;
      await this.db.put("outbox", entry);
    }
  }

  private async handleRejection(
    entry: OutboxEntry,
    code: string,
    message: string,
  ): Promise<void> {
    if (code === "RATE_LIMITED" || code === "INTERNAL_ERROR") {
      entry.lastError = message;
      await this.db.put("outbox", entry);
      this.callbacks.onFailed(entry, message);
      return;
    }
    // Permanent rejections (VALIDATION_ERROR, ID_CONFLICT, FORBIDDEN...).
    entry.state = "failed";
    entry.lastError = `${code}: ${message}`;
    await this.db.put("outbox", entry);
    this.callbacks.onFailed(entry, entry.lastError);
  }

  /** Retry a failed entry (user-initivated retry control). */
  async retry(entryId: string): Promise<OutboxEntry | null> {
    const entry = await this.db.get("outbox", entryId);
    if (!entry) return null;
    entry.state = "queued";
    entry.attempts = 0;
    entry.lastError = null;
    await this.db.put("outbox", entry);
    return entry;
  }

  async list(): Promise<OutboxEntry[]> {
    return this.db.getAllFromIndex("outbox", "by-order");
  }

  async remove(entryId: string): Promise<void> {
    await this.db.delete("outbox", entryId);
  }

  /** Seed the monotonic queue order from existing entries. */
  async initializeQueueOrder(): Promise<void> {
    const all = await this.list();
    const tx = this.db.transaction("meta", "readwrite");
    const previous = Number(await tx.store.get("queueOrder") ?? 0);
    await tx.store.put(Math.max(previous, ...all.map((e) => e.queueOrder), 0), "queueOrder");
    await tx.done;
  }
}

/**
 * Persist a recipient acknowledgement BEFORE sending it (Requirement 7.8).
 * Retried on every reconnection until the server confirms.
 */
export class AckEngine {
  constructor(private readonly db: DeadnetDB) {}

  async persistPending(messageId: string, streamId: string, deviceId: string): Promise<void> {
    const key = pendingAckKey(messageId, deviceId);
    const existing = await this.db.get("pending_acks", key);
    if (existing) return; // idempotent
    await this.db.put("pending_acks", {
      key,
      messageId,
      streamId,
      deviceId,
      createdAt: Date.now(),
    });
  }

  async flush(socket: Socket): Promise<void> {
    const pending = await this.db.getAll("pending_acks");
    for (const ack of pending) {
      if (!socket.connected) break;
      try {
        const response = await emitWithAck<{
          ok?: boolean;
          error?: { code: string; message: string };
        }>(socket, "ack:received", {
          messageId: ack.messageId,
          streamId: ack.streamId,
          kind: "device",
        });
        if (response.ok) {
          await this.db.delete("pending_acks", ack.key);
        }
        // Errors keep the ack pending for the next reconnect.
      } catch {
        // Connection lost mid-flush: the pending entry is already durable.
        break;
      }
    }
  }
}

/**
 * IndexedDB persistence (Requirements 7.1, 7.2, 8.1).
 *
 * One database per backend instance (origin) — scoping identity, history,
 * outbox, cursors, pending acknowledgements and settings to the selected
 * backend. No sensitive identity data is stored in localStorage.
 */
import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { Message, SosBroadcast } from "@deadnet/shared";
import { originScope } from "./config.js";

export interface OutboxEntry {
  id: string; // message identifier (shared with server)
  streamId: string;
  kind: "channel" | "dm" | "sos";
  content: string;
  severity: string;
  clientTimestamp: string;
  /** Monotonic composition order. */
  queueOrder: number;
  createdAt: number;
  attempts: number;
  lastError: string | null;
  state: "queued" | "failed";
  sos?: {
    manualSeverity: string | null;
    suggestedSeverity?: string;
    manualOverride: boolean;
  };
}

export interface PendingAck {
  /** Composite key: `${messageId}:${deviceId}` */
  key: string;
  messageId: string;
  streamId: string;
  deviceId: string;
  createdAt: number;
}

export function pendingAckKey(messageId: string, deviceId: string): string {
  return `${messageId}:${deviceId}`;
}

export interface DeviceIdentity {
  deviceId: string;
  username: string;
  /** Raw token kept ONLY in IndexedDB, never in localStorage or UI. */
  token: string;
  registeredAt: string;
  authFailures: number;
  hostedIdentityRejected?: boolean;
}

export interface CursorRecord {
  streamId: string;
  cursor: number;
}

export interface SosAckRecord {
  /** False until the server confirms the human action; absent on legacy confirmed records. */
  confirmed?: boolean;
  broadcastId: string;
  acknowledgedAt: string;
}

interface DeadnetSchema extends DBSchema {
  identity: { key: "device"; value: DeviceIdentity };
  messages: {
    key: string;
    value: Message & { deliveredCount?: number; recipientCount?: number };
    indexes: { "by-stream": string; "by-sequence": [string, number]; "by-status": string };
  };
  outbox: {
    key: string;
    value: OutboxEntry;
    indexes: { "by-order": number };
  };
  cursors: { key: string; value: CursorRecord };
  pending_acks: { key: string; value: PendingAck };
  sos_acknowledgements: { key: string; value: SosAckRecord };
  sos_broadcasts: {
    key: string;
    value: SosBroadcast & { acknowledged?: boolean; humanAcknowledgedByMe?: boolean; acknowledgedCount?: number };
  };
  settings: { key: string; value: unknown };
  meta: { key: string; value: unknown };
}

export type DeadnetDB = IDBPDatabase<DeadnetSchema>;

const CACHE = new Map<string, Promise<DeadnetDB>>();

export function openDeadnetDb(origin: string): Promise<DeadnetDB> {
  const scope = originScope(origin);
  let promise = CACHE.get(scope);
  if (!promise) {
    promise = openDB<DeadnetSchema>(`deadnet-${scope}`, 2, {
      upgrade(db, oldVersion, _newVersion, tx) {
        if (oldVersion < 1) {
        db.createObjectStore("identity");
        const messages = db.createObjectStore("messages", { keyPath: "id" });
        messages.createIndex("by-stream", "streamId");
        const outbox = db.createObjectStore("outbox", { keyPath: "id" });
        outbox.createIndex("by-order", "queueOrder");
        db.createObjectStore("cursors", { keyPath: "streamId" });
        db.createObjectStore("pending_acks", { keyPath: "key" });
        db.createObjectStore("sos_acknowledgements", { keyPath: "broadcastId" });
        db.createObjectStore("sos_broadcasts", { keyPath: "id" });
        db.createObjectStore("settings");
        }
        db.createObjectStore("meta");
        const messages = tx.objectStore("messages");
        messages.createIndex("by-sequence", ["streamId", "sequenceNumber"]);
        messages.createIndex("by-status", "status");
      },
    });
    CACHE.set(scope, promise);
  }
  return promise;
}

/** Purge every local store for a backend instance (identity reset). */
export async function clearInstanceData(origin: string): Promise<void> {
  const db = await openDeadnetDb(origin);
  const tx = db.transaction(
    ["identity", "messages", "outbox", "cursors", "pending_acks", "sos_acknowledgements", "sos_broadcasts", "settings", "meta"],
    "readwrite",
  );
  await Promise.all([
    tx.objectStore("identity").clear(),
    tx.objectStore("messages").clear(),
    tx.objectStore("outbox").clear(),
    tx.objectStore("cursors").clear(),
    tx.objectStore("pending_acks").clear(),
    tx.objectStore("sos_acknowledgements").clear(),
    tx.objectStore("sos_broadcasts").clear(),
    tx.objectStore("settings").clear(),
    tx.objectStore("meta").clear(),
    tx.done,
  ]);
}

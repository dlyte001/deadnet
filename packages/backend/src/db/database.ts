/**
 * SQLite persistence layer (Requirements 7.x, 3.1).
 *
 * WAL mode, enforced foreign keys, atomic message persistence.
 * The production database is NEVER deleted or recreated automatically.
 */
import Database from "better-sqlite3";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  channelStreamId,
  dmStreamId,
  SOS_GLOBAL_STREAM,
} from "@deadnet/shared";
import type { Message } from "@deadnet/shared";

const __dirname = dirname(fileURLToPath(import.meta.url));
const SCHEMA_PATH = join(__dirname, "..", "db", "schema.sql");

export interface DeviceRow {
  device_id: string;
  username: string;
  token_hash: string;
  registered_at: string;
  last_seen_at: string;
}

export interface ChannelRow {
  channel_id: string;
  name: string;
  description: string;
  created_at: string;
  is_default: number;
}

export interface MessageRow {
  id: string;
  stream_id: string;
  kind: string;
  sender_id: string;
  sender_username: string;
  content: string;
  severity: string;
  client_timestamp: string;
  server_timestamp: string;
  sequence_number: number;
}

export interface DeliveryRow {
  message_id: string;
  stream_id: string;
  recipient_id: string;
  kind: string;
  acknowledged_at: string | null;
}

export interface SosBroadcastRow {
  broadcast_id: string;
  sender_id: string;
  content: string;
  severity: string;
  manual_severity: string | null;
  classification: string;
  sequence_number: number;
  server_timestamp: string;
  client_timestamp: string;
}

export class DeadnetDatabase {
  readonly db: Database.Database;

  constructor(dbPath: string, private readonly capacity: { maxMessages: number; maxDbBytes: number } = { maxMessages: 20000, maxDbBytes: 268435456 }) {
    this.db = dbPath === ":memory:"
      ? new Database(":memory:")
      : new Database(dbPath);
    this.db.pragma("journal_mode = WAL");
    this.db.pragma("foreign_keys = ON");
    this.db.pragma("synchronous = NORMAL");
    const pageSize = Number(this.db.pragma("page_size", { simple: true }));
    this.db.pragma(`max_page_count = ${Math.max(1, Math.floor(capacity.maxDbBytes / pageSize))}`);
    this.db.pragma("journal_size_limit = 8388608");
    this.db.pragma("busy_timeout = 5000");
    this.db.exec(readFileSync(SCHEMA_PATH, "utf8"));
    this.ensureDefaultChannel();
  }

  hasStorageCapacity(): boolean {
    const pages = Number(this.db.pragma("page_count", { simple: true }));
    const size = Number(this.db.pragma("page_size", { simple: true }));
    return pages * size < this.capacity.maxDbBytes;
  }

  close(): void {
    this.db.close();
  }

  private ensureDefaultChannel(): void {
    this.db
      .prepare(
        `INSERT OR IGNORE INTO channels (channel_id, name, description, created_at, is_default)
         VALUES ('general', 'general', 'Default emergency coordination channel', ?, 1)`,
      )
      .run(new Date().toISOString());
    this.ensureStream(SOS_GLOBAL_STREAM);
    this.ensureStream(channelStreamId("general"));
  }

  ensureStream(streamId: string): void {
    this.db
      .prepare(
        `INSERT OR IGNORE INTO stream_state (stream_id, next_sequence, updated_at)
         VALUES (?, 1, ?)`,
      )
      .run(streamId, new Date().toISOString());
  }

  currentWatermark(streamId: string): number {
    this.ensureStream(streamId);
    const row = this.db
      .prepare(
        `SELECT next_sequence FROM stream_state WHERE stream_id = ?`,
      )
      .get(streamId) as { next_sequence: number } | undefined;
    return (row?.next_sequence ?? 1) - 1;
  }

  /* ------------------------------------------------------------ */
  /* Devices                                                       */
  /* ------------------------------------------------------------ */

  createDevice(deviceId: string, username: string, tokenHash: string): DeviceRow {
    const now = new Date().toISOString();
    const register = this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO devices (device_id, username, token_hash, registered_at, last_seen_at)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run(deviceId, username, tokenHash, now, now);
      // Auto-join the default general channel (Requirement 4.1).
      this.joinChannel(deviceId, "general");
    });
    register();
    return this.getDevice(deviceId)!;
  }

  getDevice(deviceId: string): DeviceRow | undefined {
    return this.db
      .prepare("SELECT * FROM devices WHERE device_id = ?")
      .get(deviceId) as DeviceRow | undefined;
  }

  getDeviceByTokenHash(tokenHash: string): DeviceRow | undefined {
    return this.db
      .prepare("SELECT * FROM devices WHERE token_hash = ?")
      .get(tokenHash) as DeviceRow | undefined;
  }

  updateUsername(deviceId: string, username: string): void {
    this.db
      .prepare("UPDATE devices SET username = ?, last_seen_at = ? WHERE device_id = ?")
      .run(username, new Date().toISOString(), deviceId);
  }

  touchDevice(deviceId: string): void {
    this.db
      .prepare("UPDATE devices SET last_seen_at = ? WHERE device_id = ?")
      .run(new Date().toISOString(), deviceId);
  }

  listDevices(): Array<{ device_id: string; username: string; registered_at: string }> {
    return this.db
      .prepare("SELECT device_id, username, registered_at FROM devices ORDER BY registered_at")
      .all() as Array<{ device_id: string; username: string; registered_at: string }>;
  }

  /* ------------------------------------------------------------ */
  /* Channels                                                      */
  /* ------------------------------------------------------------ */

  listChannels(): Array<ChannelRow & { member_count: number }> {
    return this.db
      .prepare(
        `SELECT c.*, (SELECT COUNT(*) FROM memberships m WHERE m.channel_id = c.channel_id) AS member_count
         FROM channels c ORDER BY c.created_at`,
      )
      .all() as Array<ChannelRow & { member_count: number }>;
  }

  createChannel(channelId: string, name: string, description: string): ChannelRow {
    const created = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO channels (channel_id, name, description, created_at, is_default)
         VALUES (?, ?, ?, ?, 0)`,
      )
      .run(channelId, name, description, created);
    this.ensureStream(channelStreamId(channelId));
    return this.getChannel(channelId)!;
  }

  getChannel(channelId: string): ChannelRow | undefined {
    return this.db
      .prepare("SELECT * FROM channels WHERE channel_id = ?")
      .get(channelId) as ChannelRow | undefined;
  }

  getChannelByName(name: string): ChannelRow | undefined {
    return this.db
      .prepare("SELECT * FROM channels WHERE name = ?")
      .get(name) as ChannelRow | undefined;
  }

  joinChannel(deviceId: string, channelId: string): void {
    const watermark = this.currentWatermark(channelStreamId(channelId));
    this.db
      .prepare(
        `INSERT OR IGNORE INTO memberships (channel_id, device_id, joined_at, join_watermark)
         VALUES (?, ?, ?, ?)`,
      )
      .run(channelId, deviceId, new Date().toISOString(), watermark);
  }

  leaveChannel(deviceId: string, channelId: string): void {
    this.db
      .prepare(
        "DELETE FROM memberships WHERE channel_id = ? AND device_id = ?",
      )
      .run(channelId, deviceId);
  }

  isMember(deviceId: string, channelId: string): boolean {
    const row = this.db
      .prepare(
        "SELECT 1 AS ok FROM memberships WHERE channel_id = ? AND device_id = ?",
      )
      .get(channelId, deviceId);
    return row !== undefined;
  }

  listMemberships(deviceId: string): string[] {
    return (
      this.db
        .prepare("SELECT channel_id FROM memberships WHERE device_id = ?")
        .all(deviceId) as Array<{ channel_id: string }>
    ).map((r) => r.channel_id);
  }

  channelMemberIds(channelId: string): string[] {
    return (
      this.db
        .prepare("SELECT device_id FROM memberships WHERE channel_id = ?")
        .all(channelId) as Array<{ device_id: string }>
    ).map((r) => r.device_id);
  }

  /* ------------------------------------------------------------ */
  /* Messages — atomic persistence                                 */
  /* ------------------------------------------------------------ */

  getMessage(id: string): MessageRow | undefined {
    return this.db
      .prepare("SELECT * FROM messages WHERE id = ?")
      .get(id) as MessageRow | undefined;
  }

  /**
   * Atomically: advance the stream sequence, insert the message and its
   * delivery records (and the SOS extension row when applicable).
   * Acknowledgement happens only after this transaction commits.
   */
  persistMessage(input: {
    id: string;
    streamId: string;
    kind: "channel" | "dm" | "sos";
    senderId: string;
    senderUsername: string;
    content: string;
    severity: string;
    clientTimestamp: string;
    recipientIds: string[];
    sos?: {
      manualSeverity: string | null;
      classification: string;
    };
  }): { sequence: number; serverTimestamp: string } {
    if (this.stats().messages >= this.capacity.maxMessages || !this.hasStorageCapacity()) {
      throw Object.assign(new Error("Demonstration storage capacity reached"), { code: "CAPACITY_REACHED" });
    }
    const serverTimestamp = new Date().toISOString();
    this.ensureStream(input.streamId);

    const persist = this.db.transaction(() => {
      const state = this.db
        .prepare(
          `INSERT INTO stream_state (stream_id, next_sequence, updated_at)
           VALUES (?, 2, ?)
           ON CONFLICT(stream_id)
           DO UPDATE SET next_sequence = next_sequence + 1, updated_at = excluded.updated_at
           RETURNING next_sequence - 1 AS assigned`,
        )
        .get(input.streamId, serverTimestamp) as { assigned: number };
      const sequence = state.assigned;

      this.db
        .prepare(
          `INSERT INTO messages (id, stream_id, kind, sender_id, sender_username, content,
             severity, client_timestamp, server_timestamp, sequence_number)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          input.id,
          input.streamId,
          input.kind,
          input.senderId,
          input.senderUsername,
          input.content,
          input.severity,
          input.clientTimestamp,
          serverTimestamp,
          sequence,
        );

      const insertDelivery = this.db.prepare(
        `INSERT OR IGNORE INTO delivery_records (message_id, stream_id, recipient_id, kind, acknowledged_at)
         VALUES (?, ?, ?, 'device', NULL)`,
      );
      for (const recipientId of input.recipientIds) {
        insertDelivery.run(input.id, input.streamId, recipientId);
      }

      if (input.kind === "sos" && input.sos) {
        this.db
          .prepare(
            `INSERT INTO sos_broadcasts (broadcast_id, sender_id, content, severity,
               manual_severity, classification, sequence_number, server_timestamp, client_timestamp)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            input.id,
            input.senderId,
            input.content,
            input.severity,
            input.sos.manualSeverity,
            input.sos.classification,
            sequence,
            serverTimestamp,
            input.clientTimestamp,
          );
      }

      if (input.kind === "dm") {
        // Record DM participants for stream discovery (sorted pair).
        const ref = parseDmStream(input.streamId);
        if (ref) {
          const insertMember = this.db.prepare(
            "INSERT OR IGNORE INTO dm_members (stream_id, device_id) VALUES (?, ?)",
          );
          insertMember.run(input.streamId, ref[0]);
          insertMember.run(input.streamId, ref[1]);
        }
      }

      return { sequence, serverTimestamp };
    });

    return persist();
  }

  /* ------------------------------------------------------------ */
  /* Synchronization                                              */
  /* ------------------------------------------------------------ */

  messagesAfter(
    streamId: string,
    cursor: number,
    watermark: number,
    limit: number,
  ): { messages: MessageRow[]; hasMore: boolean } {
    const rows = this.db
      .prepare(
        `SELECT * FROM messages
         WHERE stream_id = ? AND sequence_number > ? AND sequence_number <= ?
         ORDER BY sequence_number ASC
         LIMIT ?`,
      )
      .all(streamId, cursor, watermark, limit + 1) as MessageRow[];
    const hasMore = rows.length > limit;
    return { messages: rows.slice(0, limit), hasMore };
  }

  /** Sender-only receipt repair for messages already covered by a history cursor. */
  deliverySnapshot(deviceId: string, streamId: string, through: number) {
    return (this.db.prepare(`SELECT m.id, m.stream_id, COUNT(d.recipient_id) AS recipientCount,
      COALESCE(SUM(d.acknowledged_at IS NOT NULL), 0) AS deliveredCount
      FROM messages m LEFT JOIN delivery_records d ON d.message_id = m.id
      WHERE m.sender_id = ? AND m.stream_id = ? AND m.sequence_number <= ?
      GROUP BY m.id ORDER BY m.sequence_number`).all(deviceId, streamId, through) as Array<{ id: string; stream_id: string; recipientCount: number; deliveredCount: number }>).map((row) => ({
        id: row.id, streamId: row.stream_id, recipientCount: row.recipientCount,
        deliveredCount: row.deliveredCount, status: row.deliveredCount > 0 ? "delivered" as const : "sent" as const,
      }));
  }

  clientMessage(row: MessageRow, viewerId: string): Message {
    const message = rowToMessage(row);
    message.receiptRequired = Boolean(this.getDeliveryRecord(row.id, viewerId));
    if (row.sender_id === viewerId) {
      const counts = this.deliveryCounts(row.id);
      message.deliveredCount = counts.delivered;
      message.recipientCount = counts.total;
      if (counts.delivered > 0) message.status = "delivered";
    }
    return message;
  }

  dmStreamsFor(deviceId: string): string[] {
    return (
      this.db
        .prepare("SELECT stream_id FROM dm_members WHERE device_id = ?")
        .all(deviceId) as Array<{ stream_id: string }>
    ).map((r) => r.stream_id);
  }

  /* ------------------------------------------------------------ */
  /* Acknowledgements                                              */
  /* ------------------------------------------------------------ */

  getDeliveryRecord(messageId: string, recipientId: string): DeliveryRow | undefined {
    return this.db
      .prepare(
        "SELECT * FROM delivery_records WHERE message_id = ? AND recipient_id = ?",
      )
      .get(messageId, recipientId) as DeliveryRow | undefined;
  }

  acknowledgeDelivery(messageId: string, recipientId: string): string | null {
    const now = new Date().toISOString();
    const result = this.db
      .prepare(
        `UPDATE delivery_records
         SET acknowledged_at = COALESCE(acknowledged_at, ?)
         WHERE message_id = ? AND recipient_id = ?`,
      )
      .run(now, messageId, recipientId);
    if (result.changes === 0) return null;
    return this.getDeliveryRecord(messageId, recipientId)!.acknowledged_at;
  }

  deliveryCounts(messageId: string): { delivered: number; total: number } {
    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS total,
                SUM(CASE WHEN acknowledged_at IS NOT NULL THEN 1 ELSE 0 END) AS delivered
         FROM delivery_records WHERE message_id = ?`,
      )
      .get(messageId) as { total: number; delivered: number | null };
    return { delivered: row.delivered ?? 0, total: row.total };
  }

  senderOfMessage(messageId: string): string | null {
    const row = this.db
      .prepare("SELECT sender_id FROM messages WHERE id = ?")
      .get(messageId) as { sender_id: string } | undefined;
    return row?.sender_id ?? null;
  }

  /* ------------------------------------------------------------ */
  /* SOS                                                          */
  /* ------------------------------------------------------------ */

  getSosBroadcast(broadcastId: string): SosBroadcastRow | undefined {
    return this.db
      .prepare("SELECT * FROM sos_broadcasts WHERE broadcast_id = ?")
      .get(broadcastId) as SosBroadcastRow | undefined;
  }

  listSosBroadcasts(limit = 50): SosBroadcastRow[] {
    return this.db
      .prepare(
        "SELECT * FROM sos_broadcasts ORDER BY sequence_number DESC LIMIT ?",
      )
      .all(limit) as SosBroadcastRow[];
  }

  acknowledgeSos(broadcastId: string, deviceId: string): string {
    const existing = this.db
      .prepare(
        "SELECT acknowledged_at FROM sos_acknowledgements WHERE broadcast_id = ? AND acknowledged_by = ?",
      )
      .get(broadcastId, deviceId) as { acknowledged_at: string } | undefined;
    if (existing) return existing.acknowledged_at;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT OR IGNORE INTO sos_acknowledgements (broadcast_id, acknowledged_by, acknowledged_at)
         VALUES (?, ?, ?)`,
      )
      .run(broadcastId, deviceId, now);
    return now;
  }

  sosAcknowledgedCount(broadcastId: string): number {
    const row = this.db
      .prepare(
        "SELECT COUNT(*) AS n FROM sos_acknowledgements WHERE broadcast_id = ?",
      )
      .get(broadcastId) as { n: number };
    return row.n;
  }

  unacknowledgedCriticalCount(): number {
    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS n FROM sos_broadcasts
         WHERE severity IN ('critical', 'life-threatening')
         AND broadcast_id NOT IN (SELECT broadcast_id FROM sos_acknowledgements)`,
      )
      .get() as { n: number };
    return row.n;
  }

  /* ------------------------------------------------------------ */
  /* Statistics                                                    */
  /* ------------------------------------------------------------ */

  stats(): {
    devices: number;
    channels: number;
    messages: number;
    sosBroadcasts: number;
  } {
    const count = (table: string) =>
      (this.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
    return {
      devices: count("devices"),
      channels: count("channels"),
      messages: count("messages"),
      sosBroadcasts: count("sos_broadcasts"),
    };
  }
}

function parseDmStream(streamId: string): [string, string] | null {
  if (!streamId.startsWith("dm:")) return null;
  const parts = streamId.slice(3).split(":");
  if (parts.length !== 2 || parts[0]!.length === 0 || parts[1]!.length === 0) return null;
  return [parts[0]!, parts[1]!];
}

/** Convert a message row to the shared Message type. */
export function rowToMessage(row: MessageRow): Message {
  return {
    id: row.id,
    streamId: row.stream_id,
    kind: row.kind as Message["kind"],
    senderId: row.sender_id,
    senderUsername: row.sender_username,
    content: row.content,
    status: "sent",
    sequenceNumber: row.sequence_number,
    clientTimestamp: row.client_timestamp,
    serverTimestamp: row.server_timestamp,
    severity: row.severity as Message["severity"],
  };
}

export { channelStreamId, dmStreamId, SOS_GLOBAL_STREAM };

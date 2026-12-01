/** Database tests: schema, constraints, atomicity, restart (Tasks 7.2, 7.3; Req 7.x, 3.1). */
import { describe, expect, it } from "vitest";
import { DeadnetDatabase } from "../db/database.js";
import { channelStreamId, SOS_GLOBAL_STREAM } from "@deadnet/shared";
import { removeTempDb, tempDbPath } from "./helpers.js";

function seedDevice(db: DeadnetDatabase, id: string, username: string): string {
  const tokenHash = "a".repeat(64);
  void tokenHash;
  return db.createDevice(id, username, hashFor(id)).device_id;
}

function hashFor(seed: string): string {
  // Deterministic valid 64-char hex hash.
  let hash = "";
  for (let i = 0; i < 64; i++) hash += ((seed.charCodeAt(i % seed.length) + i) % 16).toString(16);
  return hash;
}

describe("database schema", () => {
  it("creates the default general channel and sos stream", () => {
    const db = new DeadnetDatabase(":memory:");
    const channel = db.getChannel("general");
    expect(channel?.name).toBe("general");
    expect(channel?.is_default).toBe(1);
    expect(db.currentWatermark(SOS_GLOBAL_STREAM)).toBe(0);
    expect(db.currentWatermark(channelStreamId("general"))).toBe(0);
    db.close();
  });

  it("enforces unique (stream_id, sequence_number)", () => {
    const db = new DeadnetDatabase(":memory:");
    const device = seedDevice(db, "dev-a", "alice");
    db.persistMessage({
      id: "m1", streamId: channelStreamId("general"), kind: "channel",
      senderId: device, senderUsername: "alice", content: "first",
      severity: "info", clientTimestamp: "2026-01-01T00:00:00.000Z", recipientIds: [],
    });
    expect(() =>
      db.persistMessage({
        id: "m2", streamId: channelStreamId("general"), kind: "channel",
        senderId: device, senderUsername: "alice", content: "second",
        severity: "info", clientTimestamp: "2026-01-01T00:00:01.000Z", recipientIds: [],
      }),
    ).not.toThrow();
    const rows = db.db
      .prepare("SELECT sequence_number FROM messages WHERE stream_id = ? ORDER BY sequence_number")
      .all(channelStreamId("general")) as Array<{ sequence_number: number }>;
    expect(rows.map((r) => r.sequence_number)).toEqual([1, 2]);
    db.close();
  });

  it("foreign keys reject messages from unknown senders", () => {
    const db = new DeadnetDatabase(":memory:");
    expect(() =>
      db.persistMessage({
        id: "mx", streamId: channelStreamId("general"), kind: "channel",
        senderId: "ghost", senderUsername: "ghost", content: "boo",
        severity: "info", clientTimestamp: "2026-01-01T00:00:00.000Z", recipientIds: [],
      }),
    ).toThrow();
    db.close();
  });
});

describe("atomic persistence transaction", () => {
  it("rolls back completely when the delivery record insert fails", () => {
    const db = new DeadnetDatabase(":memory:");
    const device = seedDevice(db, "dev-b", "bob");
    const before = counts(db);
    expect(() =>
      db.persistMessage({
        id: "m-bad", streamId: channelStreamId("general"), kind: "channel",
        senderId: device, senderUsername: "bob", content: "will fail",
        severity: "info", clientTimestamp: "2026-01-01T00:00:00.000Z",
        recipientIds: ["ghost-recipient"], // unknown device → FK failure
      }),
    ).toThrow();
    const after = counts(db);
    expect(after.messages).toBe(before.messages);
    expect(after.delivery).toBe(before.delivery);
    expect(after.sequence).toBe(before.sequence); // stream_state rolled back
    expect(db.getMessage("m-bad")).toBeUndefined();
    db.close();
  });

  it("message, delivery records and sequence commit together", () => {
    const db = new DeadnetDatabase(":memory:");
    const a = seedDevice(db, "dev-c", "carol");
    const b = seedDevice(db, "dev-d", "dave");
    const result = db.persistMessage({
      id: "m-ok", streamId: channelStreamId("general"), kind: "channel",
      senderId: a, senderUsername: "carol", content: "hello",
      severity: "info", clientTimestamp: "2026-01-01T00:00:00.000Z", recipientIds: [b],
    });
    expect(result.sequence).toBe(1);
    const countsAfter = counts(db);
    expect(countsAfter.messages).toBe(1);
    expect(countsAfter.delivery).toBe(1);
    expect(db.getDeliveryRecord("m-ok", b)).toBeDefined();
    db.close();
  });

  it("sequences are contiguous under rapid successive submits (Property 18)", () => {
    const db = new DeadnetDatabase(":memory:");
    const device = seedDevice(db, "dev-e", "erin");
    for (let i = 0; i < 25; i++) {
      db.persistMessage({
        id: `m-${i}`, streamId: channelStreamId("general"), kind: "channel",
        senderId: device, senderUsername: "erin", content: `msg ${i}`,
        severity: "info", clientTimestamp: "2026-01-01T00:00:00.000Z", recipientIds: [],
      });
    }
    const rows = db.db
      .prepare("SELECT sequence_number FROM messages WHERE stream_id = ? ORDER BY sequence_number")
      .all(channelStreamId("general")) as Array<{ sequence_number: number }>;
    const sequences = rows.map((r) => r.sequence_number);
    expect(sequences).toEqual(Array.from({ length: 25 }, (_, i) => i + 1));
    db.close();
  });
});

describe("restart persistence", () => {
  it("state survives reopening the database file", () => {
    const dbPath = tempDbPath();
    const db1 = new DeadnetDatabase(dbPath);
    const deviceId = db1.createDevice("dev-f", "frank", hashFor("frank")).device_id;
    db1.joinChannel(deviceId, "general");
    const r1 = db1.persistMessage({
      id: "m-p", streamId: channelStreamId("general"), kind: "channel",
      senderId: deviceId, senderUsername: "frank", content: "persisted",
      severity: "info", clientTimestamp: "2026-01-01T00:00:00.000Z", recipientIds: [],
    });
    expect(r1.sequence).toBe(1);
    db1.close();

    const db2 = new DeadnetDatabase(dbPath);
    expect(db2.getDevice("dev-f")?.username).toBe("frank");
    expect(db2.getMessage("m-p")?.content).toBe("persisted");
    // Sequence counters do NOT reset after restart (Requirement 8.9).
    const r2 = db2.persistMessage({
      id: "m-q", streamId: channelStreamId("general"), kind: "channel",
      senderId: deviceId, senderUsername: "frank", content: "after restart",
      severity: "info", clientTimestamp: "2026-01-01T00:00:00.000Z", recipientIds: [],
    });
    expect(r2.sequence).toBe(2);
    db2.close();
    removeTempDb(dbPath);
  });

  it("reopening never deletes existing data (no recreate)", () => {
    const dbPath = tempDbPath();
    const db1 = new DeadnetDatabase(dbPath);
    db1.createDevice("dev-g", "grace", hashFor("grace"));
    db1.close();
    const db2 = new DeadnetDatabase(dbPath);
    expect(db2.getDevice("dev-g")).toBeDefined();
    db2.close();
    removeTempDb(dbPath);
  });
});

function counts(db: DeadnetDatabase): { messages: number; delivery: number; sequence: number } {
  const messages = (db.db.prepare("SELECT COUNT(*) n FROM messages").get() as { n: number }).n;
  const delivery = (db.db.prepare("SELECT COUNT(*) n FROM delivery_records").get() as { n: number }).n;
  const sequence = (
    db.db
      .prepare("SELECT next_sequence n FROM stream_state WHERE stream_id = ?")
      .get(channelStreamId("general")) as { n: number } | undefined
  )?.n ?? 1;
  return { messages, delivery, sequence };
}

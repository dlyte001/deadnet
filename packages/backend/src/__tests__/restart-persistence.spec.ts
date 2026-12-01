/** Server restart persistence: sequence counters and history (Req 7.x, 8.9). */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DeadnetDatabase } from "../db/database.js";
import { channelStreamId } from "@deadnet/shared";
import { removeTempDb, tempDbPath } from "./helpers.js";

let dbPath: string;
let db: DeadnetDatabase;

beforeAll(() => {
  dbPath = tempDbPath();
  db = new DeadnetDatabase(dbPath);
});

afterAll(() => {
  db.close();
  removeTempDb(dbPath);
});

describe("restart does not reset sequence counters", () => {
  it("continues sequences and preserves history across restarts", () => {
    const deviceId = db.createDevice("dev-restart-01", "rester", "b".repeat(64)).device_id;
    for (let i = 0; i < 5; i++) {
      db.persistMessage({
        id: `restart-m-${i}`, streamId: channelStreamId("general"), kind: "channel",
        senderId: deviceId, senderUsername: "rester", content: `before ${i}`,
        severity: "info", clientTimestamp: "2026-01-01T00:00:00.000Z", recipientIds: [],
      });
    }
    db.close();

    // Restart: a fresh handle to the same file.
    db = new DeadnetDatabase(dbPath);
    const after = db.persistMessage({
      id: "restart-m-after", streamId: channelStreamId("general"), kind: "channel",
      senderId: deviceId, senderUsername: "rester", content: "after restart",
      severity: "info", clientTimestamp: "2026-01-01T00:00:00.000Z", recipientIds: [],
    });
    expect(after.sequence).toBe(6);
    const rows = db.db
      .prepare("SELECT COUNT(*) n FROM messages WHERE stream_id = ?")
      .get(channelStreamId("general")) as { n: number };
    expect(rows.n).toBe(6);
  });
});

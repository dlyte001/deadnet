/** Validation schema tests (Requirements 6.1, 6.8, 14.1-14.5). */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { LIMITS } from "../constants.js";
import {
  DeviceRegistrationSchema,
  HumanSosAckSchema,
  MessageSubmissionSchema,
  RecipientAckSchema,
  SosSubmissionSchema,
  SyncRequestSchema,
  UsernameChangeSchema,
} from "../schemas/index.js";

const validMessage = {
  id: "abcdefgh12345678",
  streamId: "channel:general",
  kind: "channel",
  content: "hello world",
  clientTimestamp: "2026-01-01T00:00:00.000Z",
  severity: "info",
} as const;

const validSos = {
  id: "abcdefgh12345678",
  content: "need medical help at the school",
  severity: "critical",
  manualSeverity: null,
  clientTimestamp: "2026-01-01T00:00:00.000Z",
} as const;

describe("message submission schema", () => {
  it("accepts a valid message", () => {
    expect(MessageSubmissionSchema.safeParse(validMessage).success).toBe(true);
  });

  it("rejects empty and over-length content", () => {
    expect(
      MessageSubmissionSchema.safeParse({ ...validMessage, content: "" }).success,
    ).toBe(false);
    expect(
      MessageSubmissionSchema.safeParse({
        ...validMessage,
        content: "x".repeat(LIMITS.messageContentChars + 1),
      }).success,
    ).toBe(false);
  });

  it("rejects invalid severity (unknown is allowed as unclassified, garbage is not)", () => {
    expect(
      MessageSubmissionSchema.safeParse({ ...validMessage, severity: "unknown" })
        .success,
    ).toBe(true);
    expect(
      MessageSubmissionSchema.safeParse({ ...validMessage, severity: "severe" })
        .success,
    ).toBe(false);
    expect(
      MessageSubmissionSchema.safeParse({ ...validMessage, severity: "" }).success,
    ).toBe(false);
  });

  it("rejects payloads over the 4 KB budget", () => {
    expect(
      MessageSubmissionSchema.safeParse({
        ...validMessage,
        content: "y".repeat(5000),
      }).success,
    ).toBe(false);
  });

  it("rejects malformed stream identifiers", () => {
    for (const streamId of ["", "garbage", "channel:", "dm:only-one"]) {
      expect(
        MessageSubmissionSchema.safeParse({ ...validMessage, streamId }).success,
      ).toBe(false);
    }
  });

  it("rejects unknown extra fields (strict)", () => {
    expect(
      MessageSubmissionSchema.safeParse({
        ...validMessage,
        senderId: "attacker",
      }).success,
    ).toBe(false);
  });

  it("rejects non-uuid-like identifiers", () => {
    expect(
      MessageSubmissionSchema.safeParse({ ...validMessage, id: "x" }).success,
    ).toBe(false);
  });

  it("arbitrary unicode content round-trips when within limits", () => {
    fc.assert(
      fc.property(
        fc
          .string({ minLength: 1, maxLength: 500 })
          .filter((s) => s.trim().length > 0),
        (content) => {
          const result = MessageSubmissionSchema.safeParse({
            ...validMessage,
            content,
          });
          expect(result.success).toBe(true);
        },
      ),
      { numRuns: 200 },
    );
  });
});

describe("SOS submission schema", () => {
  it("accepts a valid SOS", () => {
    expect(SosSubmissionSchema.safeParse(validSos).success).toBe(true);
  });

  it("accepts every valid severity level", () => {
    for (const severity of ["info", "warning", "critical", "life-threatening"]) {
      expect(
        SosSubmissionSchema.safeParse({ ...validSos, severity }).success,
      ).toBe(true);
    }
  });

  it("rejects invalid severity including unknown (SOS must be classified manually)", () => {
    expect(
      SosSubmissionSchema.safeParse({ ...validSos, severity: "unknown" }).success,
    ).toBe(false);
    expect(
      SosSubmissionSchema.safeParse({ ...validSos, severity: "mild" }).success,
    ).toBe(false);
  });

  it("rejects empty content", () => {
    expect(
      SosSubmissionSchema.safeParse({ ...validSos, content: "" }).success,
    ).toBe(false);
  });

  it("defaults manualOverride to false and validates strict shape", () => {
    const parsed = SosSubmissionSchema.parse(validSos);
    expect(parsed.manualOverride).toBe(false);
    expect(
      SosSubmissionSchema.safeParse({ ...validSos, extra: 1 }).success,
    ).toBe(false);
  });
});

describe("registration, auth, and username schemas", () => {
  it("accepts a valid registration", () => {
    expect(
      DeviceRegistrationSchema.safeParse({
        deviceId: "abcdefgh12345678",
        username: "alice",
      }).success,
    ).toBe(true);
  });

  it("rejects invalid usernames", () => {
    for (const username of ["", "  ", "x".repeat(33), "bad<script>"]) {
      expect(
        DeviceRegistrationSchema.safeParse({ deviceId: "abcdefgh12345678", username })
          .success,
      ).toBe(false);
    }
  });

  it("accepts a valid username change", () => {
    expect(UsernameChangeSchema.safeParse({ username: "survivor-01" }).success).toBe(
      true,
    );
  });
});

describe("sync and acknowledgement schemas", () => {
  it("accepts a valid sync request", () => {
    expect(
      SyncRequestSchema.safeParse({
        streams: [{ streamId: "channel:general", cursor: 5 }],
      }).success,
    ).toBe(true);
  });

  it("rejects cursors below zero and non-array stream lists", () => {
    expect(
      SyncRequestSchema.safeParse({
        streams: [{ streamId: "channel:general", cursor: -1 }],
      }).success,
    ).toBe(false);
    expect(
      SyncRequestSchema.safeParse({ streams: [] }).success,
    ).toBe(false);
  });

  it("recipient acks must be kind device; human acks are separate", () => {
    expect(
      RecipientAckSchema.safeParse({
        messageId: "abcdefgh12345678",
        streamId: "channel:general",
        kind: "device",
      }).success,
    ).toBe(true);
    expect(
      RecipientAckSchema.safeParse({
        messageId: "abcdefgh12345678",
        streamId: "channel:general",
        kind: "human",
      }).success,
    ).toBe(false);
    expect(
      HumanSosAckSchema.safeParse({
        broadcastId: "abcdefgh12345678",
        acknowledgedBy: "abcdefgh87654321",
        acknowledgedAt: "2026-01-01T00:00:00.000Z",
      }).success,
    ).toBe(true);
  });
});

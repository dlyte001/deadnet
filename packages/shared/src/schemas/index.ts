/**
 * Zod validation schemas (Requirements 6.1, 6.8, 14.1-14.5).
 *
 * All schemas are pure. Sender identity is NEVER derived from client
 * payloads: `senderId` is attached server-side from the authenticated
 * connection after validation.
 */
import { z } from "zod";
import { LIMITS, MESSAGE_KINDS, SEVERITY_LEVELS } from "../constants.js";
import { SOS_GLOBAL_STREAM } from "../streams.js";

const deviceIdSchema = z
  .string()
  .min(8)
  .max(64)
  .regex(/^[A-Za-z0-9_-]+$/, "deviceId must be alphanumeric, - or _");

const usernameSchema = z
  .string()
  .trim()
  .min(LIMITS.usernameMinChars)
  .max(LIMITS.usernameChars)
  .regex(
    /^[A-Za-z0-9_.\- ]+$/,
    "username may contain letters, digits, spaces, . _ -",
  );

const tokenSchema = z
  .string()
  .length(64)
  .regex(/^[0-9a-f]{64}$/, "token must be 64 lowercase hex characters");

const streamIdSchema = z
  .string()
  .min(1)
  .max(160)
  .refine(
    (id) =>
      id === SOS_GLOBAL_STREAM ||
      /^channel:[A-Za-z0-9_-]+$/.test(id) ||
      /^dm:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+$/.test(id),
    "malformed stream id",
  );

const isoTimestampSchema = z.iso.datetime();

const severitySchema = z.enum(SEVERITY_LEVELS);

const messageContentSchema = z
  .string()
  .min(1)
  .max(LIMITS.messageContentChars);

/** Total serialized payload must stay within the 4 KB budget. */
export function payloadWithinLimit(payload: unknown): boolean {
  const size = new TextEncoder().encode(JSON.stringify(payload) ?? "").byteLength;
  return size <= LIMITS.payloadBytes;
}

/* ---------------------------------------------------------------- */

export const DeviceRegistrationSchema = z.object({
  deviceId: deviceIdSchema,
  username: usernameSchema,
});
export type DeviceRegistrationInput = z.infer<typeof DeviceRegistrationSchema>;

export const DeviceAuthSchema = z.object({
  deviceId: deviceIdSchema,
  token: tokenSchema,
});
export type DeviceAuthInput = z.infer<typeof DeviceAuthSchema>;

export const UsernameChangeSchema = z.object({
  username: usernameSchema,
});
export type UsernameChangeInput = z.infer<typeof UsernameChangeSchema>;

export const MessageSubmissionSchema = z
  .object({
    id: deviceIdSchema,
    streamId: streamIdSchema,
    kind: z.enum(MESSAGE_KINDS),
    content: messageContentSchema,
    clientTimestamp: isoTimestampSchema,
    severity: severitySchema.or(z.literal("unknown")).default("unknown"),
  })
  .strict()
  .refine(payloadWithinLimit, {
    message: `payload exceeds ${LIMITS.payloadBytes} bytes`,
  });
export type MessageSubmissionInput = z.infer<typeof MessageSubmissionSchema>;

export const SosSubmissionSchema = z
  .object({
    id: deviceIdSchema,
    content: messageContentSchema,
    /** Manually chosen severity; never auto-downgraded (Requirements 6.2). */
    severity: severitySchema,
    /** Severity suggested by the advisory classifier before manual override. */
    suggestedSeverity: severitySchema.or(z.literal("unknown")).optional(),
    /** Manually chosen severity; never auto-downgraded (Requirements 6.2). */
    manualSeverity: severitySchema.nullable().default(null),
    manualOverride: z.boolean().default(false),
    clientTimestamp: isoTimestampSchema,
  })
  .strict()
  .refine(payloadWithinLimit, {
    message: `payload exceeds ${LIMITS.payloadBytes} bytes`,
  });
export type SosSubmissionInput = z.infer<typeof SosSubmissionSchema>;

export const ChannelCreateSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1)
    .max(LIMITS.channelNameChars)
    .regex(/^[A-Za-z0-9_.\- ]+$/, "channel name has invalid characters"),
  description: z.string().max(280).default(""),
});
export type ChannelCreateInput = z.infer<typeof ChannelCreateSchema>;

export const ChannelMembershipSchema = z.object({
  channelId: deviceIdSchema,
  deviceId: deviceIdSchema,
});
export type ChannelMembershipInput = z.infer<typeof ChannelMembershipSchema>;

export const SyncRequestStreamSchema = z.object({
  streamId: streamIdSchema,
  cursor: z.number().int().min(0),
});

export const SyncRequestSchema = z
  .object({
    streams: z.array(SyncRequestStreamSchema).min(1).max(64),
  })
  .strict();
export type SyncRequestInput = z.infer<typeof SyncRequestSchema>;

export const RecipientAckSchema = z
  .object({
    messageId: deviceIdSchema,
    streamId: streamIdSchema,
    kind: z.literal("device"),
  })
  .strict();
export type RecipientAckInput = z.infer<typeof RecipientAckSchema>;

export const HumanSosAckSchema = z
  .object({
    broadcastId: deviceIdSchema,
    acknowledgedBy: deviceIdSchema,
    acknowledgedAt: isoTimestampSchema,
  })
  .strict();
export type HumanSosAckInput = z.infer<typeof HumanSosAckSchema>;

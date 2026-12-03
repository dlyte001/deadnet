import type { Message } from "@deadnet/shared";
export function message(n: number, streamId = "channel:general"): Message {
  return { id: `message-${n}`, streamId, kind: streamId === "sos:global" ? "sos" : "channel", senderId: "sender01", senderUsername: "Sender", content: `message ${n}`, sequenceNumber: n, status: "sent", severity: "critical", clientTimestamp: new Date().toISOString(), serverTimestamp: new Date().toISOString() };
}

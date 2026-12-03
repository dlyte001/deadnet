/**
 * Messaging interface (Requirements 3.3, 3.6, 4.x, 5.x, 7.5).
 */
import { useEffect, useMemo, useState } from "react";
import { Hash, Plus, Send, Users } from "lucide-react";
import { dmStreamId } from "@deadnet/shared";
import { useApp } from "../state/store.js";
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  Modal,
  StateChip,
  TextInput,
} from "../components/ui.js";

type Conversation =
  | { type: "channel"; channelId: string; name: string; streamId: string }
  | { type: "dm"; deviceId: string; name: string; streamId: string };

export function Messages() {
  const {
    channels,
    devices,
    messages,
    identity,
    composeMessage,
    joinChannel, leaveChannel,
    createChannel,
    outbox,
    retryOutboxEntry,
    removeOutboxEntry,
    phase,
  } = useApp();

  const [selected, setSelected] = useState<Conversation | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [newChannelName, setNewChannelName] = useState("");
  const [createError, setCreateError] = useState<string | null>(null);

  const conversations: Conversation[] = useMemo(() => {
    const list: Conversation[] = channels.map((c) => ({
      type: "channel",
      channelId: c.channelId,
      name: c.name,
      streamId: `channel:${c.channelId}`,
    }));
    for (const device of devices) {
      if (device.deviceId === identity?.deviceId) continue;
      list.push({
        type: "dm",
        deviceId: device.deviceId,
        name: device.username,
        streamId: dmStreamId(identity?.deviceId ?? "", device.deviceId),
      });
    }
    return list;
  }, [channels, devices, identity]);

  useEffect(() => {
    if (!selected && conversations.length > 0) {
      const general = conversations.find((c) => c.name === "general") ?? conversations[0]!;
      setSelected(general);
    }
  }, [conversations, selected]);

  const history = selected ? (messages.get(selected.streamId) ?? []) : [];
  const queuedEntries = outbox.filter(
    (e) => selected && e.streamId === selected.streamId,
  );

  async function onSend(event: React.FormEvent) {
    event.preventDefault();
    if (!selected || draft.trim().length === 0) return;
    const content = draft.trim();
    setSendError(null);
    if (selected.type === "channel" && !channels.find((c) => c.channelId === selected.channelId)?.joined) { setSendError("Join this channel before sending."); return; }
    try { await composeMessage(
      selected.streamId,
      selected.type === "dm" ? "dm" : "channel",
      content,
    ); setDraft((current) => current === draft ? "" : current); } catch (err) { setSendError((err as Error).message); }
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 lg:flex-row">
      {sendError && <ErrorState message={sendError} />}
      {/* Conversation list */}
      <Card
        title="Conversations"
        className="lg:w-64 lg:shrink-0"
        actions={
          <Button variant="ghost" onClick={() => setCreateOpen(true)} aria-label="Create channel">
            <Plus aria-hidden className="h-4 w-4" />
          </Button>
        }
      >
        <ul className="space-y-1">
          {conversations.map((conversation) => {
            const active = selected?.streamId === conversation.streamId;
            return (
              <li key={conversation.streamId}>
                <button
                  onClick={() => setSelected(conversation)}
                  aria-current={active ? "true" : undefined}
                  className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm ${
                    active
                      ? "bg-primary/10 text-primary"
                      : "text-slate-300 hover:bg-slate-800/60"
                  }`}
                >
                  {conversation.type === "channel" ? (
                    <Hash aria-hidden className="h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <Users aria-hidden className="h-3.5 w-3.5 shrink-0" />
                  )}
                  <span className="truncate" title={conversation.name}>
                    {conversation.type === "dm"
                      ? `${conversation.name} (direct)`
                      : conversation.name}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </Card>

      {/* Conversation */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col rounded border border-slate-800 bg-surface">
        {selected ? (
          <>
            <header className="flex flex-wrap gap-2 items-center justify-between border-b border-slate-800 px-4 py-2">
              <div className="min-w-0 flex flex-wrap items-center gap-2 text-sm">
                {selected.type === "channel" ? (
                  <Hash aria-hidden className="h-4 w-4 text-primary" />
                ) : (
                  <Users aria-hidden className="h-4 w-4 text-primary" />
                )}
                <span className="font-semibold text-slate-200">{selected.name}</span>
                <span className="break-all font-mono text-[10px] text-slate-600">
                  {selected.streamId}
                </span>
              </div>
              {selected.type === "channel" &&
                !channels.find((c) => c.channelId === selected.channelId)?.joined && (
                  <Button variant="connected" onClick={() => void joinChannel(selected.channelId).catch((err: Error) => setSendError(err.message))}>
                    Join channel
                  </Button>
                )}
              {selected.type === "channel" && channels.find((c) => c.channelId === selected.channelId)?.joined && (
                <Button variant="ghost" onClick={() => void leaveChannel(selected.channelId).catch((err: Error) => setSendError(err.message))}>Leave channel</Button>
              )}
            </header>

            <div
              className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4"
              role="log"
              aria-label="Message history"
            >
              {history.length === 0 && queuedEntries.length === 0 && (
                <EmptyState
                  message="No messages in this stream yet."
                  hint="Messages you send are stored locally first, then delivered."
                />
              )}
              {history.map((message) => (
                <MessageRow
                  key={message.id}
                  sender={message.senderUsername}
                  content={message.content}
                  timestamp={message.serverTimestamp ?? message.clientTimestamp}
                  mine={message.senderId === identity?.deviceId}
                  status={message.status}
                  deliveredCount={
                    (message as { deliveredCount?: number }).deliveredCount
                  }
                  recipientCount={
                    (message as { recipientCount?: number }).recipientCount
                  }
                />
              ))}
              {queuedEntries.filter((entry) => !history.some((message) => message.id === entry.id)).map((entry) => (
                <MessageRow
                  key={`outbox-${entry.id}`}
                  sender={identity?.username ?? ""}
                  content={entry.content}
                  timestamp={entry.clientTimestamp}
                  mine
                  status={entry.state === "failed" ? "failed" : "queued"}
                  retry={
                    entry.state === "failed"
                      ? {
                          onRetry: () => void retryOutboxEntry(entry.id),
                          onRemove: () => void removeOutboxEntry(entry.id),
                        }
                      : undefined
                  }
                />
              ))}
            </div>

            <form
              onSubmit={onSend}
              className="flex items-end gap-2 border-t border-slate-800 p-3"
            >
              <div className="flex-1">
                <label htmlFor="composer" className="sr-only">
                  Message
                </label>
                <textarea
                  id="composer"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder={
                    phase === "connected"
                      ? "Compose a message… (stored locally first)"
                      : "Offline — messages are queued and sent after reconnection"
                  }
                  rows={2}
                  maxLength={2000}
                  className="w-full resize-none rounded border border-slate-700 bg-base px-3 py-2 text-sm text-slate-200 placeholder:text-slate-600 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
                />
              </div>
              <Button type="submit" disabled={draft.trim().length === 0}>
                <Send aria-hidden className="h-4 w-4" />
                Send
              </Button>
            </form>
          </>
        ) : (
          <div className="flex flex-1 items-center justify-center">
            <EmptyState message="Select a conversation." />
          </div>
        )}
      </div>

      <Modal open={createOpen} title="Create channel" onClose={() => setCreateOpen(false)}>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (newChannelName.trim().length === 0) {
              setCreateError("Name is required.");
              return;
            }
            try {
              await createChannel(newChannelName.trim(), "");
              setCreateOpen(false);
              setNewChannelName("");
              setCreateError(null);
            } catch (err) {
              setCreateError((err as Error).message);
            }
          }}
          className="space-y-4"
        >
          <Field label="Channel name" error={createError}>
            <TextInput
              value={newChannelName}
              onChange={(e) => setNewChannelName(e.target.value)}
              maxLength={64}
              autoFocus
            />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Create</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export function MessageRow({
  sender,
  content,
  timestamp,
  mine,
  status,
  deliveredCount,
  recipientCount,
  retry,
}: {
  sender: string;
  content: string;
  timestamp: string;
  mine: boolean;
  status: "queued" | "sent" | "delivered" | "failed" | "simulated";
  deliveredCount?: number;
  recipientCount?: number;
  retry?: { onRetry: () => void; onRemove: () => void };
}) {
  return (
    <div className={`flex ${mine ? "justify-end" : "justify-start"}`}>
      <div
        className={`min-w-0 max-w-[85%] rounded-lg border px-3 py-2 ${
          mine
            ? "border-primary/30 bg-primary/5"
            : "border-slate-700 bg-base"
        }`}
      >
        <div className="mb-0.5 flex items-center gap-2 text-[10px] text-slate-500">
          <span className="font-mono text-primary">{sender}</span>
          <time dateTime={timestamp} title={new Date(timestamp).toLocaleString()}>{new Date(timestamp).toLocaleTimeString()}</time>
          {!(status === "delivered" && recipientCount !== undefined) && <StateChip status={status} />}
          {mine && recipientCount !== undefined && (
            <span className="font-mono">
              {deliveredCount ?? 0}/{recipientCount} delivered
            </span>
          )}
        </div>
        {/* Plain-text rendering: React escapes everything, preserving
            legitimate angle brackets without executing HTML. */}
        <p className="whitespace-pre-wrap break-words text-sm text-slate-200">
          {content}
        </p>
        {retry && (
          <div className="mt-2 flex gap-2">
            <Button variant="ghost" onClick={retry.onRetry}>
              Retry
            </Button>
            <Button variant="ghost" onClick={retry.onRemove}>
              Discard
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

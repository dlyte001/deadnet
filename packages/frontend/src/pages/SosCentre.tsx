/**
 * SOS Centre (Requirements 6.5-6.7, 18.2-18.3).
 * Independent of emergency classification (Phase 8).
 */
import { useState } from "react";
import { HeartPulse, Send } from "lucide-react";
import { useApp } from "../state/store.js";
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  Modal,
  PrototypeLabel,
  StateChip,
} from "../components/ui.js";

const SEVERITIES = ["info", "warning", "critical", "life-threatening"] as const;
type Severity = (typeof SEVERITIES)[number];

export function SosCentre() {
  const { sosAlerts, composeSos, acknowledgeSos, outbox, identity, messages, phase } = useApp();
  const [error, setError] = useState<string | null>(null);
  const [content, setContent] = useState("");
  const [severity, setSeverity] = useState<Severity>("critical");
  const [confirmOpen, setConfirmOpen] = useState(false);

  const queuedSos = outbox.filter((e) => e.kind === "sos");
  const unacknowledged = sosAlerts.filter(
    (a) =>
      (a.severity === "critical" || a.severity === "life-threatening") &&
      !a.humanAcknowledgedByMe,
  );

  const visible = [...sosAlerts]
    .sort((a, b) => a.sequenceNumber - b.sequenceNumber);

  async function onConfirmed() {
    setConfirmOpen(false);
    try { await composeSos(content.trim(), severity); setContent(""); setError(null); }
    catch (err) { setError((err as Error).message); }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="flex items-center gap-2 font-mono text-xl font-bold tracking-widest text-slate-100">
          <HeartPulse aria-hidden className="h-5 w-5 text-emergency" />
          SOS CENTRE
        </h1>
        <PrototypeLabel />
        {unacknowledged.length > 0 && (
          <span className="rounded-full border border-emergency/50 bg-emergency/10 px-2 py-0.5 font-mono text-xs text-emergency">
            {unacknowledged.length} unacknowledged critical alert
            {unacknowledged.length > 1 ? "s" : ""}
          </span>
        )}
      </div>

      {error && <ErrorState message={error} />}
      <Card title="Broadcast an emergency alert">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (content.trim().length > 0) setConfirmOpen(true);
          }}
          className="space-y-3"
        >
          <Field
            label="Emergency description"
            hint="Describe the situation, location and people affected. This does NOT reach emergency services — only devices connected to this local network."
          >
            <textarea
              value={content}
              onChange={(e) => setContent(e.target.value)}
              rows={3}
              maxLength={2000}
              className="w-full resize-none rounded border border-slate-700 bg-base px-3 py-2 text-sm text-slate-200 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
              placeholder="e.g. Fire on the third floor of the school, 12 people trapped"
            />
          </Field>
          <fieldset>
            <legend className="mb-1 block text-xs font-medium uppercase tracking-wider text-slate-400">
              Severity
            </legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {SEVERITIES.map((level) => {
                const active = severity === level;
                return (
                  <button
                    key={level}
                    type="button"
                    onClick={() => setSeverity(level)}
                    aria-pressed={active}
                    className={`rounded border px-2 py-1.5 font-mono text-xs uppercase tracking-wider ${
                      active
                        ? level === "life-threatening" || level === "critical"
                          ? "border-emergency bg-emergency/10 text-emergency"
                          : "border-primary bg-primary/10 text-primary"
                        : "border-slate-700 text-slate-400 hover:bg-slate-800"
                    }`}
                  >
                    {level}
                  </button>
                );
              })}
            </div>
          </fieldset>
          <Button
            type="submit"
            variant="danger"
            disabled={content.trim().length === 0}
            className="w-full sm:w-auto"
          >
            <Send aria-hidden className="h-4 w-4" />
            Send SOS broadcast
          </Button>
        </form>
      </Card>

      {queuedSos.length > 0 && (
        <Card title="Outgoing SOS (local queue)">
          <ul className="space-y-2">
            {queuedSos.map((entry) => (
              <li
                key={entry.id}
                className="flex items-center gap-2 rounded border border-amber-500/30 bg-amber-500/5 p-2 text-sm"
              >
                <StateChip status={entry.state === "failed" ? "failed" : "queued"} />
                <span className="min-w-0 flex-1 truncate text-slate-300">{entry.content}</span>
                <span className="font-mono text-[10px] text-slate-500">{entry.severity}</span>
                {entry.lastError && <span role="alert" className="text-emergency">{entry.lastError}</span>}
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card title="Active alerts (ordered by server sequence)">
        {visible.length === 0 ? (
          <EmptyState
            message="No emergency broadcasts recorded."
            hint="Received SOS broadcasts appear here in server order."
          />
        ) : (
          <ul className="space-y-3">
            {visible.map((alert) => (
              <li
                key={alert.id}
                className={`rounded border p-3 ${
                  alert.severity === "life-threatening" || alert.severity === "critical"
                    ? alert.humanAcknowledgedByMe
                      ? "border-slate-700 bg-slate-800/40 opacity-75"
                      : "border-emergency bg-emergency/10"
                    : "border-slate-700 bg-base"
                }`}
              >
                <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-500">
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono uppercase tracking-wider ${
                      alert.severity === "critical" || alert.severity === "life-threatening"
                        ? "bg-emergency/20 text-emergency"
                        : "bg-slate-800 text-slate-300"
                    }`}
                  >
                    {alert.severity}
                  </span>
                  <span className="font-mono text-primary">{alert.senderUsername}</span>
                  <span>seq {alert.sequenceNumber}</span>
                  <span>{new Date(alert.serverTimestamp).toLocaleString()}</span>
                  <span className="ml-auto font-mono">
                    {alert.acknowledgedCount ?? 0} human ack
                    {(alert.acknowledgedCount ?? 0) === 1 ? "" : "s"}
                  </span>
                </div>
                <p className="mt-1 break-words text-sm text-slate-200">{alert.content}</p>
                {alert.senderId === identity?.deviceId && (() => {
                  const delivery = messages.get("sos:global")?.find((m) => m.id === alert.id);
                  return delivery?.recipientCount !== undefined && <p className="text-xs text-slate-400">{delivery.deliveredCount ?? 0}/{delivery.recipientCount} delivered to devices</p>;
                })()}
                {(
                  <div className="mt-2">
                    {alert.humanAcknowledgedByMe ? (
                      <span className="text-xs text-connected">
                        You acknowledged this alert
                      </span>
                    ) : (
                      <Button
                        variant="ghost"
                        disabled={phase !== "connected"}
                        title={phase !== "connected" ? "Reconnect to confirm acknowledgement" : undefined}
                        onClick={() => void acknowledgeSos(alert.id)}
                      >
                        Acknowledge (human confirmation)
                      </Button>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Modal
        open={confirmOpen}
        title="Confirm emergency broadcast"
        onClose={() => setConfirmOpen(false)}
      >
        <p className="text-sm text-slate-300">
          Send a <strong className="text-emergency uppercase">{severity}</strong> SOS
          broadcast to every device on this local network? Broadcasts are stored
          locally first and delivered as soon as the server is reachable.
        </p>
        <p className="mt-2 text-xs text-slate-500">
          This is an experimental prototype. It does not contact emergency
          services and does not guarantee delivery.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setConfirmOpen(false)}>
            Cancel
          </Button>
          <Button variant="danger" onClick={() => void onConfirmed()}>
            Confirm and send
          </Button>
        </div>
      </Modal>
    </div>
  );
}

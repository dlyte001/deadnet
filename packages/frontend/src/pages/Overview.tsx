/**
 * Emergency operations dashboard (Requirements 1.1-1.5, 15.7).
 * Real backend data only; internet availability stays unknown/unverified.
 */
import { useEffect } from "react";
import { Activity, HeartPulse, MessageSquare, Users, Wifi, WifiOff } from "lucide-react";
import { useApp } from "../state/store.js";
import { Card, EmptyState, PrototypeLabel, StatusDot } from "../components/ui.js";

export function Overview() {
  const {
    stats,
    devices,
    messages,
    sosAlerts,
    phase,
    serverReachable,
    sessionMessages,
    browserOnline,
    refreshStats,
    refreshDevices,
    username,
  } = useApp();

  useEffect(() => {
    void refreshStats();
    void refreshDevices();
    const interval = setInterval(() => {
      void refreshStats();
      void refreshDevices();
    }, 1000);
    return () => clearInterval(interval);
  }, [refreshStats, refreshDevices]);

  const serverConnected = phase === "connected" && serverReachable;
  const messageCount = [...messages.values()].reduce((n, list) => n + list.length, 0);
  const unacknowledged = sosAlerts.filter(
    (a) =>
      (a.severity === "critical" || a.severity === "life-threatening") &&
      !a.humanAcknowledgedByMe,
  );
  const recent = [...messages.values()]
    .flat()
    .sort((a, b) => (b.sequenceNumber ?? 0) - (a.sequenceNumber ?? 0))
    .slice(0, 8);

  const criticalAlert = unacknowledged[0];

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      {criticalAlert && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded border border-emergency bg-emergency/10 p-4"
        >
          <HeartPulse aria-hidden className="mt-1 h-5 w-5 animate-pulse text-emergency" />
          <div className="min-w-0">
            <p className="font-mono text-xs uppercase tracking-widest text-emergency">
              Active emergency broadcast · {criticalAlert.severity}
            </p>
            <p className="mt-1 break-words text-sm text-slate-200">
              {criticalAlert.senderUsername}: {criticalAlert.content}
            </p>
            <p className="mt-1 text-xs text-slate-400">
              Server sequence {criticalAlert.sequenceNumber} ·{" "}
              {new Date(criticalAlert.serverTimestamp).toLocaleString()}
            </p>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <h1 className="font-mono text-xl font-bold tracking-widest text-slate-100">
          EMERGENCY OPERATIONS
        </h1>
        <PrototypeLabel />
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Stat icon={<Users aria-hidden className="h-4 w-4" />} label="Connected devices"
          value={stats ? `${stats.connectedDevices}/${stats.devices}` : "—"} />
        <Stat icon={<Activity aria-hidden className="h-4 w-4" />} label="Channels"
          value={stats ? String(stats.channels) : "—"} />
        <Stat icon={<MessageSquare aria-hidden className="h-4 w-4" />} label="Server messages"
          value={stats ? String(stats.messages) : "—"} />
        <Stat icon={<MessageSquare aria-hidden className="h-4 w-4" />} label="Messages sent this session" value={String(sessionMessages)} />
        <Stat icon={<MessageSquare aria-hidden className="h-4 w-4" />} label="Local history"
          value={String(messageCount)} />
        <Stat icon={<HeartPulse aria-hidden className="h-4 w-4" />} label="SOS broadcasts"
          value={stats ? String(stats.sosBroadcasts) : "—"} />
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <Card title="Connectivity">
          <ul className="space-y-2 text-sm">
            <li className="flex items-center justify-between">
              <span className="text-slate-400">Local server</span>
              <StatusDot
                tone={serverConnected ? "connected" : "emergency"}
                label={serverConnected ? "Connected" : "Disconnected"}
              />
            </li>
            <li className="flex items-center justify-between">
              <span className="text-slate-400">Browser network status</span>
              <span className="flex items-center gap-1.5 text-xs text-slate-400">
                {browserOnline ? (
                  <Wifi aria-hidden className="h-3.5 w-3.5" />
                ) : (
                  <WifiOff aria-hidden className="h-3.5 w-3.5" />
                )}
                {browserOnline ? "Online (informational)" : "Offline"}
              </span>
            </li>
            <li className="flex items-center justify-between">
              <span className="text-slate-400">Internet availability</span>
              <span className="font-mono text-xs text-slate-500">UNKNOWN / UNVERIFIED</span>
            </li>
            <li className="flex items-center justify-between">
              <span className="text-slate-400">Deployment mode</span>
              <span className="font-mono text-xs text-slate-300">
                {stats?.deploymentMode ?? "—"}
              </span>
            </li>
            <li className="flex items-center justify-between">
              <span className="text-slate-400">Local server address</span>
              <span className="font-mono text-xs text-slate-300">
                {stats ? `${stats.localServer.protocol}://${stats.localServer.host}:${stats.localServer.port}` : "—"}
              </span>
            </li>
          </ul>
        </Card>

        <Card title="Device identity">
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between gap-2">
              <dt className="text-slate-400">Callsign</dt>
              <dd className="font-mono text-slate-200">{username || "—"}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-slate-400">Registered devices seen</dt>
              <dd className="font-mono text-slate-200">{devices.length}</dd>
            </div>
          </dl>
        </Card>
      </div>

      <Card title="Recent activity">
        {recent.length === 0 ? (
          <EmptyState
            message="No messages yet."
            hint="Activity appears here once devices exchange messages."
          />
        ) : (
          <ul className="space-y-2">
            {recent.map((message) => (
              <li
                key={message.id}
                className="flex items-baseline gap-2 border-b border-slate-800/60 pb-2 text-sm last:border-0"
              >
                <span className="shrink-0 font-mono text-xs text-primary">
                  {message.senderUsername}
                </span>
                <span className="min-w-0 flex-1 truncate text-slate-300">
                  {message.content}
                </span>
                <span className="shrink-0 font-mono text-[10px] text-slate-600">
                  {message.streamId}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function Stat({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
}) {
  return (
    <div className="rounded border border-slate-800 bg-surface p-3">
      <div className="mb-2 flex items-center gap-2 text-slate-500">
        {icon}
        <span className="text-[10px] uppercase tracking-wider">{label}</span>
      </div>
      <p className="font-mono text-xl font-bold text-slate-100">{value}</p>
    </div>
  );
}

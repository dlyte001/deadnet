/**
 * Responsive application shell: persistent desktop sidebar, collapsible
 * mobile navigation, connectivity header, global emergency alert area.
 */
import { useState } from "react";
import {
  Activity,
  Brain,
  HeartPulse,
  Map as MapIcon,
  Menu,
  MessageSquare,
  Radiation,
  Settings as SettingsIcon,
  Wifi,
  X,
} from "lucide-react";
import type { ReactNode } from "react";
import { useApp } from "../state/store.js";
import { PrototypeLabel, StatusDot } from "./ui.js";

export type PageId =
  | "overview"
  | "messages"
  | "sos"
  | "network-map"
  | "intelligence"
  | "simulator"
  | "settings";

export const PAGES: Array<{ id: PageId; label: string; icon: typeof Activity; phase?: string; hidden?: boolean }> = [
  { id: "overview", label: "Overview", icon: Activity },
  { id: "messages", label: "Messages", icon: MessageSquare },
  { id: "sos", label: "SOS Centre", icon: HeartPulse },
  { id: "network-map", label: "Network Map", icon: MapIcon },

  { id: "intelligence", label: "Emergency Intelligence", icon: Brain, phase: "Unavailable", hidden: true },
  { id: "simulator", label: "Survival Simulator", icon: Radiation },
  { id: "settings", label: "Settings", icon: SettingsIcon },
];

export function AppShell({
  page,
  onNavigate,
  children,
}: {
  page: PageId;
  onNavigate: (page: PageId) => void;
  children: ReactNode;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { phase, serverReachable, browserOnline, identity, backendUrl, sosAlerts, stats } = useApp();

  const serverConnected = phase === "connected" && serverReachable;

  const nav = (
    <nav aria-label="Primary" className="flex flex-col gap-1">
      {PAGES.filter((entry) => !entry.hidden).map((entry) => {
        const Icon = entry.icon;
        const active = entry.id === page;
        return (
          <button
            key={entry.id}
            onClick={() => {
              onNavigate(entry.id);
              setMobileOpen(false);
            }}
            aria-current={active ? "page" : undefined}
            className={`flex items-center gap-3 rounded px-3 py-2 text-left text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary ${
              active
                ? "bg-primary/10 text-primary"
                : "text-slate-400 hover:bg-slate-800/60 hover:text-slate-200"
            }`}
          >
            <Icon aria-hidden className="h-4 w-4 shrink-0" />
            <span className="flex-1">{entry.label}</span>
            {entry.phase && (
              <span className="rounded border border-slate-700 px-1 py-0.5 font-mono text-[9px] uppercase text-slate-500">
                {entry.phase}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );

  return (
    <div className="flex min-h-screen bg-base text-slate-200">
      {/* Desktop sidebar */}
      <aside className="hidden w-60 shrink-0 flex-col border-r border-slate-800 bg-surface md:flex">
        <div className="flex items-center gap-2 border-b border-slate-800 px-4 py-4">
          <Radiation aria-hidden className="h-6 w-6 text-primary" />
          <div>
            <p className="font-mono text-lg font-bold tracking-widest text-slate-100">DEADNET</p>
            <p className="text-[10px] text-slate-500">
              When the world goes offline, humanity stays connected.
            </p>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto p-3">{nav}</div>
      </aside>

      {/* Mobile navigation */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex flex-col bg-base md:hidden">
          <div className="flex items-center justify-between border-b border-slate-800 px-4 py-4">
            <p className="font-mono text-lg font-bold tracking-widest">DEADNET</p>
            <button
              aria-label="Close menu"
              onClick={() => setMobileOpen(false)}
              className="rounded p-2 text-slate-400 hover:bg-slate-800"
            >
              <X aria-hidden className="h-5 w-5" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-3">{nav}</div>
          <div className="border-t border-slate-800 p-3">
            <PrototypeLabel />
          </div>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Header */}
        <header className="flex items-center gap-3 border-b border-slate-800 bg-surface px-4 py-3">
          <button
            aria-label="Open menu"
            className="rounded p-1.5 text-slate-400 hover:bg-slate-800 md:hidden"
            onClick={() => setMobileOpen(true)}
          >
            <Menu aria-hidden className="h-5 w-5" />
          </button>
          <div className="flex items-center gap-2">
            <StatusDot
              tone={serverConnected ? "connected" : "emergency"}
              label={serverConnected ? "Local server: connected" : "Local server: disconnected"}
            />
          </div>
          <div className="flex items-center gap-2">
            <StatusDot
              tone="idle"
              label={
                browserOnline
                  ? "Browser network: online (informational)"
                  : "Browser network: offline"
              }
            />
          </div>
          <div className="ml-auto flex items-center gap-3">
            {identity && (
              <span className="hidden font-mono text-xs text-slate-500 sm:inline">
                {identity.username} · dev…{identity.deviceId.slice(-4)}
              </span>
            )}
            <span className="hidden font-mono text-[10px] text-slate-600 md:inline">
              {backendUrl.replace(/^https?:\/\//, "")}
            </span>
          </div>
        </header>

        <Wifi aria-hidden className="hidden" />

        <PrototypeLabel />
        {stats?.deploymentMode === "hosted" && <p role="note" className="border-b border-primary/30 bg-primary/5 px-4 py-2 text-xs text-slate-300">Public demonstration · internet required. Use fictional data only; no confidential or real emergency information. LAN mode is intended for internet-independent communication.{stats.storageMode !== "persistent" && <span className="block text-primary">Temporary hosted demo: identities, messages and server history may reset when the instance restarts or sleeps.</span>}</p>}
        {page !== "overview" && sosAlerts.some((a) => !a.humanAcknowledgedByMe && (a.severity === "critical" || a.severity === "life-threatening")) && <div role="alert" className="border border-emergency bg-emergency/10 p-3 text-emergency"><button onClick={() => onNavigate("sos")}>Unacknowledged emergency — open SOS Centre</button></div>}
        <main className="min-w-0 flex-1 overflow-y-auto p-4">{children}</main>
      </div>
    </div>
  );
}

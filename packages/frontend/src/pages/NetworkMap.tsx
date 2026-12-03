import { useEffect, useMemo, useState } from "react";
import { ReactFlow, type Edge } from "@xyflow/react";
import { Check, Copy, Map as MapIcon, RefreshCw, Server } from "lucide-react";
import { useApp } from "../state/store.js";
import { Button, Card, EmptyState, ErrorState, Field, PrototypeLabel, StatusDot, TextInput } from "../components/ui.js";
import { GraphChrome, NetworkMetric, useMeasuredNodes, networkNodeTypes, type NetworkNode } from "../components/network/GraphElements.js";
import { realTopology, serverAddress, shortDeviceId } from "../lib/topology.js";

export function NetworkMap() {
  const { devices, phase, serverReachable, presenceStatus, presenceError, refreshDevices, refreshStats, stats, backendUrl, identity } = useApp();
  const [selected, setSelected] = useState<string | null>(null);
  const [configured, setConfigured] = useState("");
  const [copyStatus, setCopyStatus] = useState("");
  const [graphError, setGraphError] = useState<string | null>(null);
  const connected = phase === "connected" && serverReachable;
  const available = connected && presenceStatus === "ready";
  useEffect(() => { void refreshDevices(); void refreshStats(); }, [refreshDevices, refreshStats]);
  useEffect(() => { setConfigured(""); setSelected(null); setCopyStatus(""); }, [backendUrl]);
  const topology = useMemo(() => realTopology(devices, available), [devices, available]);
  const nodes = useMemo<NetworkNode[]>(() => {
    const count = topology.devices.length;
    return [{ id: "deadnet-server", type: "network", selected: selected === "server", position: { x: 360, y: 240 }, data: { kind: "server", label: "DEADNET server", detail: connected ? "Authenticated connection active" : "Server connection unavailable", enabled: connected } }, ...topology.devices.map((device, index) => {
      const angle = (index / Math.max(count, 1)) * Math.PI * 2 - Math.PI / 2;
      const radius = Math.max(240, count * 38);
      return { id: `device-${device.deviceId}`, type: "network" as const, selected: selected === device.deviceId, position: { x: 360 + Math.cos(angle) * radius * 1.3, y: 240 + Math.sin(angle) * radius }, data: { kind: "device" as const, label: device.username, detail: shortDeviceId(device.deviceId), enabled: true, endpoint: device.deviceId === identity?.deviceId ? "This device" : undefined } };
    })];
  }, [topology, connected, identity?.deviceId, selected]);
  const [measuredNodes, onNodesChange] = useMeasuredNodes(nodes);
  const edges: Edge[] = topology.edges.map((edge) => ({ ...edge, type: "straight", style: { stroke: "#22C55E", strokeWidth: 1.5, opacity: 0.6 } }));
  const info = serverAddress(backendUrl, stats?.localServer);
  const selectedDevice = topology.devices.find((device) => device.deviceId === selected);
  const resolvedAddress = useMemo(() => {
    if (!configured.trim()) return info.address;
    try {
      const url = new URL(configured.trim());
      if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || !serverAddress(url.origin).address) return null;
      return url.origin;
    } catch { return null; }
  }, [configured, info.address]);
  async function copyAddress() {
    if (!resolvedAddress) return;
    try { await navigator.clipboard.writeText(resolvedAddress); setCopyStatus("Address copied"); }
    catch { setCopyStatus("Clipboard unavailable on this origin. Select and copy the address text below."); }
  }
  return <div className="mx-auto max-w-7xl space-y-4">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="mb-1 text-[10px] uppercase tracking-[0.25em] text-connected">Live infrastructure · authenticated presence</p><h1 className="flex items-center gap-2 font-mono text-xl font-bold tracking-widest"><MapIcon aria-hidden className="h-5 w-5 text-connected" />NETWORK MAP</h1></div><PrototypeLabel /></div>
    <p className="max-w-3xl text-sm text-slate-400">Real devices communicate through the DEADNET server. Lines show server-mediated sessions, not physical connections between clients or a mesh network.</p>
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <NetworkMetric label="Connected devices" value={available ? topology.devices.length : "—"} tone="text-connected" />
      <NetworkMetric label="Server connectivity" value={connected ? "Connected" : "Disconnected"} tone={connected ? "text-connected" : "text-emergency"} />
      <NetworkMetric label="Deployment mode" value={connected ? stats?.deploymentMode ?? "Loading…" : "Unverified"} />
      <NetworkMetric label="Communication" value="Via server" />
    </div>
    {connected && presenceStatus === "loading" && <p role="status" className="text-sm text-slate-400">Loading authenticated presence…</p>}
    {connected && presenceStatus === "error" && <ErrorState message={presenceError ?? "Authenticated presence unavailable."} onRetry={() => void refreshDevices()} />}
    {!connected && <div role="status" className="rounded border border-emergency/40 bg-emergency/5 p-3 text-sm text-slate-300">Server disconnected. Live device presence cannot be verified; cached devices are hidden. Reconnect to restore the map.</div>}
    {available && topology.devices.length === 0 && <EmptyState message="No connected authenticated devices reported." hint="Open DEADNET on another device on this LAN and register to join the map." />}
    <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_280px]">
      <section aria-label="Live server topology" className="network-canvas real-canvas relative overflow-hidden rounded border border-slate-800 bg-base">
        <div className="pointer-events-none absolute left-4 top-4 z-10 rounded border border-connected/30 bg-surface/95 px-3 py-2 text-[10px] uppercase tracking-wider text-connected">Real infrastructure · server-mediated</div>
        <ReactFlow nodes={measuredNodes} onNodesChange={onNodesChange} edges={edges} nodeTypes={networkNodeTypes} nodesDraggable={false} nodesConnectable={false} edgesReconnectable={false} deleteKeyCode={null} onNodeClick={(_event, node) => setSelected(node.id.startsWith("device-") ? node.id.slice(7) : "server")} fitView fitViewOptions={{ padding: "32px", maxZoom: 1 }} minZoom={0.15} maxZoom={2} forceColorMode="dark" onError={(code, text) => { if (code !== "002") setGraphError(text); }} aria-label="Real authenticated device connections to the DEADNET server">
          <GraphChrome fitKey={topology.devices.map((d) => d.deviceId).join(",")} />
        </ReactFlow>
      </section>
      <div className="space-y-3">
        <Card title="Inspect a real device"><label className="mb-3 block text-xs text-slate-400">Connected device<select aria-label="Inspect connected device" className="network-select mt-2" value={selectedDevice?.deviceId ?? ""} onChange={(event) => setSelected(event.target.value)}><option value="">Select device</option>{topology.devices.map((device) => <option key={device.deviceId} value={device.deviceId}>{device.username} · {shortDeviceId(device.deviceId)}</option>)}</select></label>
          {selectedDevice ? <dl className="space-y-3 break-words text-xs"><div><dt className="text-slate-500">Callsign</dt><dd className="mt-1 font-mono text-slate-200">{selectedDevice.username}</dd></div><div><dt className="text-slate-500">Device identifier</dt><dd className="mt-1 break-all font-mono text-slate-300">{selectedDevice.deviceId}</dd></div><div><dt className="sr-only">Status</dt><dd><StatusDot tone="connected" label="Authenticated · connected" /></dd></div><div><dt className="text-slate-500">Transport</dt><dd className="mt-1 text-slate-300">Client ↔ DEADNET server</dd></div></dl> : <p className="text-xs leading-relaxed text-slate-400">Select a device on the map or in the list. {selected === "server" ? `Server origin: ${backendUrl}` : "Only verified connected devices appear."}</p>}
        </Card>
        <Card title="Topology legend"><ul className="space-y-3 text-xs text-slate-400"><li className="flex items-center gap-2"><Server aria-hidden className="h-4 w-4 text-primary" />Central server</li><li><StatusDot tone="connected" label="Real authenticated device" /></li><li>Solid line: server-mediated session</li><li>Simulated nodes are not physical devices. They appear only in Survival Simulator.</li></ul></Card>
        <Button variant="ghost" onClick={() => { void refreshDevices(); void refreshStats(); }} className="w-full"><RefreshCw aria-hidden className="h-4 w-4" />Refresh presence</Button>
      </div>
    </div>
    {graphError && <ErrorState message={`Visualization: ${graphError}`} />}
    <Card title="Connect another device">
      <div className="grid gap-4 md:grid-cols-2"><div><p className="mb-2 text-xs text-slate-400">{info.explanation}</p><p className="break-all font-mono text-xs text-slate-500">Current backend: {backendUrl}</p></div><div className="space-y-2"><Field label="Configured LAN sharing address" hint="Optional configuration, not automatic discovery. Reachability is unverified."><TextInput aria-label="Configured LAN sharing address" value={configured} onChange={(event) => { setConfigured(event.target.value); setCopyStatus(""); }} placeholder="http://192.168.1.20:4000" /></Field>{configured && !resolvedAddress && <p role="alert" className="text-xs text-emergency">Enter an HTTP(S) address reachable by other devices, not localhost or a wildcard.</p>}<div className="flex flex-wrap items-center gap-3"><code className="min-w-0 flex-1 select-all break-all text-xs text-primary">{resolvedAddress ?? "LAN address requires configuration"}</code><Button variant="ghost" disabled={!resolvedAddress} onClick={() => void copyAddress()}>{copyStatus === "Address copied" ? <Check aria-hidden className="h-4 w-4" /> : <Copy aria-hidden className="h-4 w-4" />}Copy address</Button></div><p role="status" className="text-xs text-slate-400">{copyStatus}</p></div></div>
    </Card>
  </div>;
}

/** Entirely local simulation. Deliberately does not import application/transport state. */
import { useEffect, useMemo, useReducer, useState } from "react";
import { ReactFlow, type Edge, type OnNodesChange } from "@xyflow/react";
import { Link2, Plus, RadioTower, RotateCcw, Send, Unplug } from "lucide-react";
import { activeSimulationGraph, createSimulationState, reduceSimulation, simulationAlternatives, simulationLinkId, simulationRoute } from "@deadnet/shared";
import { Button, Card, ErrorState, Field, PrototypeLabel, StateChip, TextInput } from "../components/ui.js";
import { GraphChrome, NetworkMetric, networkNodeTypes, simulationEdgeTypes, useMeasuredNodes, useReducedMotion, type NetworkNode } from "../components/network/GraphElements.js";

export function SurvivalSimulator() {
  const [state, dispatch] = useReducer(reduceSimulation, undefined, createSimulationState);
  const [selected, setSelected] = useState("B");
  const [nodeName, setNodeName] = useState("");
  const [linkFrom, setLinkFrom] = useState("A");
  const [linkTo, setLinkTo] = useState("F");
  const [content, setContent] = useState("Supplies ready at shelter. Confirm safe passage.");
  const [selectedEdge, setSelectedEdge] = useState<string | null>(null);
  const [graphError, setGraphError] = useState<string | null>(null);
  const reducedMotion = useReducedMotion();
  const activeGraph = useMemo(() => activeSimulationGraph(state), [state]);
  const route = useMemo(() => simulationRoute(state), [state]);
  const alternatives = useMemo(() => simulationAlternatives(state), [state]);
  const busy = state.transmission.status === "in-transit";
  useEffect(() => {
    if (!busy) return;
    const timer = setTimeout(() => dispatch({ type: "tick" }), reducedMotion ? 0 : 600);
    return () => clearTimeout(timer);
  }, [state.transmission, busy, reducedMotion]);
  const node = state.nodes.find((item) => item.id === selected);
  const nodes = useMemo<NetworkNode[]>(() => state.nodes.map((n) => ({
    id: n.id, type: "network", position: n.position, selected: selected === n.id,
    data: { kind: "simulated", label: `${n.id} · ${n.label}`, detail: n.enabled ? "Virtual relay · local simulation" : "Simulated failure · disabled", enabled: n.enabled, active: busy && state.transmission.remaining[0] === n.id, endpoint: state.source === n.id ? "SIMULATED SOURCE" : state.destination === n.id ? "SIMULATED DESTINATION" : undefined },
  })), [state.nodes, selected, busy, state.transmission.remaining, state.source, state.destination]);
  const [measuredNodes, onMeasuredNodesChange] = useMeasuredNodes(nodes);
  const highlighted = new Set((busy ? state.transmission.remaining : route ?? []).slice(1).map((id, index) => simulationLinkId((busy ? state.transmission.remaining : route!)![index]!, id)));
  const edges: Edge[] = state.links.map(([a, b]) => {
    const id = simulationLinkId(a, b);
    const enabled = activeGraph.edges.some(([x, y]) => simulationLinkId(x, y) === id);
    const playing = busy && !reducedMotion && simulationLinkId(state.transmission.remaining[0]!, state.transmission.remaining[1] ?? state.transmission.remaining[0]!) === id;
    return { id, selected: selectedEdge === id, source: a, target: b, type: "packet", data: { playing, reverse: state.transmission.remaining[0] === b, playbackKey: state.nextEvent }, style: { stroke: !enabled ? "#EF4444" : highlighted.has(id) ? "#FF7849" : "#64748b", strokeWidth: highlighted.has(id) ? 3 : 1.5, opacity: enabled ? 1 : 0.4, strokeDasharray: enabled ? "6 5" : "3 7" }, ariaLabel: `Simulated connection ${a} to ${b}` };
  });
  const onNodesChange: OnNodesChange<NetworkNode> = (changes) => {
    onMeasuredNodesChange(changes);
    for (const change of changes) if (change.type === "position" && change.position) dispatch({ type: "move-node", id: change.id, position: change.position });
  };
  const routeText = route ? route.join(" → ") : "No available route";
  const deliveryLabel = { idle: "Ready", "in-transit": "In transit", delivered: "Delivered", undeliverable: "Undeliverable" }[state.transmission.status];
  return <div className="mx-auto max-w-7xl space-y-4">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="mb-1 text-[10px] uppercase tracking-[0.25em] text-primary">Simulation laboratory · local only</p><h1 className="flex items-center gap-2 font-mono text-xl font-bold tracking-widest"><RadioTower aria-hidden className="h-5 w-5 text-primary" />SURVIVAL SIMULATOR</h1></div><PrototypeLabel /></div>
    <div className="flex flex-wrap items-center gap-3 rounded border border-primary/30 bg-primary/5 p-3"><StateChip status="simulated" /><p className="min-w-0 flex-1 text-xs leading-relaxed text-slate-300">All nodes, connections, routes, messages, metrics and events below are simulated. Virtual multi-hop routing is not physical mesh networking. Nothing here sends real messages or emergency alerts.</p></div>
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6" aria-label="Simulated graph metrics">
      <NetworkMetric label="Simulated total nodes" value={state.nodes.length} />
      <NetworkMetric label="Simulated active nodes" value={activeGraph.nodes.length} tone="text-connected" />
      <NetworkMetric label="Simulated disconnected nodes" value={state.nodes.length - activeGraph.nodes.length} tone="text-emergency" />
      <NetworkMetric label="Simulated active links" value={activeGraph.edges.length} />
      <NetworkMetric label="Simulated successful sends" value={state.successful} tone="text-connected" />
      <NetworkMetric label="Simulated unsuccessful sends" value={state.unsuccessful} tone="text-emergency" />
    </div>
    <div className="flex flex-wrap items-center gap-2" aria-label="Simulated demonstration scenarios"><span className="mr-1 text-[10px] uppercase tracking-wider text-slate-400">Simulation scenarios</span>
      <Button variant="ghost" onClick={() => { dispatch({ type: "scenario", scenario: "normal" }); setSelected("B"); }}>A · Normal operation</Button>
      <Button variant="ghost" onClick={() => { dispatch({ type: "scenario", scenario: "relay-failure" }); setSelected("B"); }}>B · Relay failure</Button>
      <Button variant="ghost" onClick={() => { dispatch({ type: "scenario", scenario: "partition" }); setSelected("C"); }}>C · Network partition</Button>
      <Button variant="ghost" onClick={() => { dispatch({ type: "reset" }); setSelected("B"); setLinkFrom("A"); setLinkTo("F"); }}><RotateCcw aria-hidden className="h-4 w-4" />Reset simulation</Button>
    </div>
    <div className="grid items-center gap-3 rounded border border-primary/30 bg-surface p-3 md:grid-cols-[minmax(0,1fr)_auto_auto]" aria-live="polite">
      <div><p className="text-[10px] uppercase tracking-wider text-slate-500">Selected simulated route · {route ? `${route.length - 1} hops` : "unreachable"}</p><p data-testid="simulation-route" className="mt-1 break-words font-mono text-sm text-primary">{routeText}</p></div>
      <div className="flex items-center gap-3 font-mono text-xs"><span className="text-slate-400">Simulated hops: <span data-testid="simulation-hops">{route ? route.length - 1 : "—"}</span></span><span data-testid="simulation-outcome" className={state.transmission.status === "undeliverable" ? "text-emergency" : state.transmission.status === "delivered" ? "text-connected" : "text-primary"}>{deliveryLabel}</span></div>
      <Button disabled={busy || !content.trim()} onClick={() => dispatch({ type: "send", content, instant: reducedMotion })}><Send aria-hidden className="h-4 w-4" />Send simulated message</Button>
    </div>
    {state.error && <ErrorState message={`Simulation: ${state.error}`} />}
    <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
      <section aria-label="Simulated routing graph" className="network-canvas simulation-canvas relative overflow-hidden rounded border border-primary/30 bg-base">
        <div className="pointer-events-none absolute left-4 top-4 z-10 rounded border border-primary/30 bg-surface/95 px-3 py-2 text-[10px] uppercase tracking-wider text-primary">Simulation · dashed virtual links</div>
        <ReactFlow nodes={measuredNodes} edges={edges} nodeTypes={networkNodeTypes} edgeTypes={simulationEdgeTypes} onNodesChange={onNodesChange} onNodeClick={(_event, n) => setSelected(n.id)} onConnect={(connection) => { if (connection.source && connection.target) dispatch({ type: "add-link", from: connection.source, to: connection.target }); }} onEdgesDelete={(deleted) => { for (const edge of deleted) dispatch({ type: "remove-link", from: edge.source, to: edge.target }); }} onEdgesChange={(changes) => { for (const change of changes) if (change.type === "select") setSelectedEdge(change.selected ? change.id : null); }} edgesReconnectable={false} deleteKeyCode={["Backspace", "Delete"]} onNodesDelete={(deleted) => { for (const n of deleted) dispatch({ type: "remove-node", id: n.id }); }} fitView fitViewOptions={{ padding: "32px", maxZoom: 1 }} minZoom={0.15} maxZoom={2} forceColorMode="dark" onError={(code, text) => { if (code !== "002") setGraphError(text); }} aria-label="Simulated nodes and virtual routing links">
          <GraphChrome fitKey={state.nodes.map((n) => n.id).join(",")} />
        </ReactFlow>
      </section>
      <div className="space-y-3">
        <Card title="Simulated node controls"><label className="block text-xs text-slate-400">Selected simulated node<select aria-label="Selected simulated node" className="network-select mt-2" value={node?.id ?? ""} onChange={(event) => setSelected(event.target.value)}><option value="">Select a simulated node</option>{state.nodes.map((item) => <option key={item.id} value={item.id}>{item.id} · {item.label}{item.enabled ? "" : " (disabled)"}</option>)}</select></label>
          {node && <><p className="my-3 text-xs text-slate-400">Simulated {node.id}: <span className={node.enabled ? "text-connected" : "text-emergency"}>{node.enabled ? "active" : "disconnected (disabled)"}</span></p><div className="flex flex-wrap gap-2"><Button variant={node.enabled ? "danger" : "connected"} onClick={() => dispatch({ type: "toggle-node", id: node.id })}><Unplug aria-hidden className="h-4 w-4" />{node.enabled ? "Disable node" : "Restore node"}</Button><Button variant="ghost" onClick={() => dispatch({ type: "remove-node", id: node.id })}>Remove node</Button></div></>}
          <form className="mt-4 space-y-2 border-t border-slate-800 pt-3" onSubmit={(event) => { event.preventDefault(); dispatch({ type: "add-node", label: nodeName }); if (nodeName.trim() && nodeName.length <= 32 && state.nodes.length < 24) { setSelected(`N${state.nextId}`); setNodeName(""); } }}><Field label="New simulated node name"><TextInput maxLength={32} value={nodeName} onChange={(event) => setNodeName(event.target.value)} placeholder="e.g. Rescue relay" /></Field><Button type="submit" variant="ghost" className="w-full"><Plus aria-hidden className="h-4 w-4" />Add simulated node</Button></form>
        </Card>
        <Card title="Simulated connections"><form className="space-y-2" onSubmit={(event) => { event.preventDefault(); dispatch({ type: "add-link", from: linkFrom, to: linkTo }); }}><div className="grid grid-cols-2 gap-2"><label className="text-xs text-slate-400">Link from<select aria-label="Simulated connection from" className="network-select mt-1" value={state.nodes.some((n) => n.id === linkFrom) ? linkFrom : ""} onChange={(event) => setLinkFrom(event.target.value)}><option value="">Select</option>{state.nodes.map((n) => <option key={n.id}>{n.id}</option>)}</select></label><label className="text-xs text-slate-400">Link to<select aria-label="Simulated connection to" className="network-select mt-1" value={state.nodes.some((n) => n.id === linkTo) ? linkTo : ""} onChange={(event) => setLinkTo(event.target.value)}><option value="">Select</option>{state.nodes.map((n) => <option key={n.id}>{n.id}</option>)}</select></label></div><Button type="submit" variant="ghost" className="w-full"><Link2 aria-hidden className="h-4 w-4" />Create simulated link</Button></form>
          <p className="my-2 text-[10px] text-slate-500">Or drag from a node’s right handle to another’s left handle. Select a link and press Delete, or remove it below.</p><ul className="max-h-36 space-y-1 overflow-auto" aria-label="Simulated connections">{state.links.map(([a, b]) => <li key={simulationLinkId(a, b)} className="flex items-center justify-between gap-2 border-t border-slate-800 pt-1 text-xs"><span className="font-mono text-slate-400">Simulated {a} ↔ {b}</span><button className="rounded px-2 py-1 text-emergency hover:bg-emergency/10" aria-label={`Remove simulated link ${a} ${b}`} onClick={() => dispatch({ type: "remove-link", from: a, to: b })}>Remove</button></li>)}</ul>
        </Card>
      </div>
    </div>
    {graphError && <ErrorState message={`Simulation visualization: ${graphError}`} />}
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="Simulated message transmission" actions={<StateChip status="simulated" />}>
        <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); dispatch({ type: "send", content, instant: reducedMotion }); }}>
          <div className="grid grid-cols-2 gap-3"><label className="text-xs text-slate-400">Simulated source<select aria-label="Simulated source" className="network-select mt-1" disabled={busy} value={state.source} onChange={(event) => dispatch({ type: "endpoints", source: event.target.value, destination: state.destination })}><option value="">Select source</option>{state.nodes.map((n) => <option key={n.id} value={n.id} disabled={!n.enabled}>{n.id} · {n.label}{!n.enabled ? " (disabled)" : ""}</option>)}</select></label><label className="text-xs text-slate-400">Simulated destination<select aria-label="Simulated destination" className="network-select mt-1" disabled={busy} value={state.destination} onChange={(event) => dispatch({ type: "endpoints", source: state.source, destination: event.target.value })}><option value="">Select destination</option>{state.nodes.map((n) => <option key={n.id} value={n.id} disabled={!n.enabled}>{n.id} · {n.label}{!n.enabled ? " (disabled)" : ""}</option>)}</select></label></div>
          <Field label="Simulated message"><textarea className="network-select min-h-20 resize-y" rows={2} maxLength={2000} value={content} onChange={(event) => setContent(event.target.value)} /></Field>
          <div className="flex flex-wrap items-center gap-3"><Button type="submit" disabled={busy || !content.trim()}><Send aria-hidden className="h-4 w-4" />Send custom simulated message</Button><span className="text-[10px] text-slate-500">{reducedMotion ? "Reduced motion: instant simulated playback" : "Simulated playback: 600 ms per hop · illustrative delay only"}</span></div>
        </form>
        <div aria-live="polite" className="mt-4 space-y-2 rounded border border-slate-700 bg-base p-3 font-mono text-xs"><p className="text-slate-400">Selected simulated route: <span className="text-primary" >{routeText}</span></p><p className="text-slate-400">Simulated hop count: <span >{route ? route.length - 1 : "—"}</span></p><p className="text-slate-400">Simulated delivery outcome: <span  className={state.transmission.status === "undeliverable" ? "text-emergency" : state.transmission.status === "delivered" ? "text-connected" : "text-primary"}>{deliveryLabel}</span></p>{busy && <p className="text-primary">Simulated message at {state.transmission.remaining[0]} · next hop {state.transmission.remaining[1] ?? "destination"}</p>}{state.transmission.content && <p className="break-words text-slate-400">Simulated payload: {state.transmission.content}</p>}</div>
        <p className="mb-1 mt-3 text-[10px] uppercase tracking-wider text-slate-500">Other available simulated routes</p>{alternatives.length ? <ul className="space-y-1 font-mono text-xs text-slate-400">{alternatives.map((alternative) => <li key={alternative.join()}>Simulated {alternative.join(" → ")} · {alternative.length - 1} hops</li>)}</ul> : <p className="text-xs text-slate-500">No alternative simulated route currently available.</p>}
      </Card>
      <Card title="Simulation event log"><p className="mb-3 text-xs text-slate-500">Local simulation only · latest 80 events · ordered by event number. No latency, signal-strength or physical mesh measurements.</p><ol aria-label="Simulation event log" className="max-h-[390px] space-y-2 overflow-auto font-mono text-xs">{[...state.events].reverse().map((event) => <li key={event.id} className="flex gap-3 border-l border-primary/30 py-1 pl-3"><span className="text-slate-600">{String(event.id).padStart(3, "0")}</span><span className="break-words text-slate-400">{event.message}</span></li>)}</ol></Card>
    </div>
    <p className="text-xs text-slate-500">Simulation legend: dashed links are virtual connections; orange highlights the calculated route; red marks simulated failures. Simulated nodes are not physical devices. Disconnected-node count means disabled simulated nodes. Reset clears the local graph, log and transmission counters.</p>
  </div>;
}

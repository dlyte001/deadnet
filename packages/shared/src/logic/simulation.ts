/** In-memory SIMULATION ONLY. No Message, Socket.IO, database or SOS types. */
import { computeRoute, type SimulationGraph } from "./routing.js";

export interface SimulatedNode {
  id: string;
  label: string;
  enabled: boolean;
  position: { x: number; y: number };
}
export type SimulationOutcome = "idle" | "in-transit" | "delivered" | "undeliverable";
export interface SimulationState {
  nodes: SimulatedNode[];
  links: Array<[string, string]>;
  source: string;
  destination: string;
  nextId: number;
  successful: number;
  unsuccessful: number;
  transmission: { status: SimulationOutcome; content: string; remaining: string[]; traversed: string[] };
  events: Array<{ id: number; message: string }>;
  nextEvent: number;
  error: string | null;
}
export type SimulationAction =
  | { type: "add-node"; label: string }
  | { type: "remove-node"; id: string }
  | { type: "toggle-node"; id: string }
  | { type: "move-node"; id: string; position: { x: number; y: number } }
  | { type: "add-link" | "remove-link"; from: string; to: string }
  | { type: "endpoints"; source: string; destination: string }
  | { type: "send"; content: string; instant?: boolean }
  | { type: "tick" }
  | { type: "scenario"; scenario: "normal" | "relay-failure" | "partition" }
  | { type: "reset" };

export function simulationLinkId(a: string, b: string): string { return [a, b].sort().join("--"); }
function log(state: SimulationState, message: string): SimulationState {
  return { ...state, nextEvent: state.nextEvent + 1, events: [...state.events, { id: state.nextEvent, message: `SIMULATED · ${message}` }].slice(-80) };
}
export function createSimulationState(): SimulationState {
  return {
    nodes: [
      { id: "A", label: "Shelter", position: { x: 20, y: 160 } },
      { id: "B", label: "North relay", position: { x: 260, y: 20 } },
      { id: "C", label: "South relay", position: { x: 260, y: 300 } },
      { id: "D", label: "Medical relay", position: { x: 500, y: 20 } },
      { id: "E", label: "Supply relay", position: { x: 500, y: 300 } },
      { id: "F", label: "Field team", position: { x: 740, y: 160 } },
    ].map((n) => ({ ...n, enabled: true })),
    links: [["A", "B"], ["A", "C"], ["B", "D"], ["C", "E"], ["D", "F"], ["E", "F"], ["B", "C"], ["D", "E"]],
    source: "A", destination: "F", nextId: 1, successful: 0, unsuccessful: 0,
    transmission: { status: "idle", content: "", remaining: [], traversed: [] },
    events: [{ id: 0, message: "SIMULATED · Demonstration ready. No real messages are sent." }], nextEvent: 1, error: null,
  };
}
export function activeSimulationGraph(state: SimulationState): SimulationGraph {
  const nodes = state.nodes.filter((n) => n.enabled).map((n) => n.id);
  const active = new Set(nodes);
  return { nodes, edges: state.links.filter(([a, b]) => active.has(a) && active.has(b)) };
}
export function simulationRoute(state: SimulationState): string[] | null {
  return computeRoute(activeSimulationGraph(state), state.source, state.destination);
}
export function simulationAlternatives(state: SimulationState): string[][] {
  const graph = activeSimulationGraph(state), route = simulationRoute(state);
  if (!route) return [];
  const alternatives = new Map<string, string[]>();
  // Bounded alternatives: remove each selected-path link and reuse tested BFS.
  for (let i = 1; i < route.length; i++) {
    const excluded = simulationLinkId(route[i - 1]!, route[i]!);
    const candidate = computeRoute({ nodes: graph.nodes, edges: graph.edges.filter(([a, b]) => simulationLinkId(a, b) !== excluded) }, state.source, state.destination);
    if (candidate) alternatives.set(candidate.join("|"), candidate);
  }
  return [...alternatives.values()].sort((a, b) => a.length - b.length || a.join().localeCompare(b.join())).slice(0, 3);
}
function failed(state: SimulationState, reason: string): SimulationState {
  return log({ ...state, unsuccessful: state.unsuccessful + 1,
    transmission: { ...state.transmission, status: "undeliverable", remaining: [] } }, `Undeliverable: ${reason}`);
}
function replan(state: SimulationState): SimulationState {
  if (state.transmission.status !== "in-transit") return state;
  const current = state.transmission.remaining[0]!;
  const remaining = computeRoute(activeSimulationGraph(state), current, state.destination);
  if (!remaining) return failed(state, "no active path from the current relay to destination.");
  if (remaining.join() === state.transmission.remaining.join()) return state;
  return log({ ...state, transmission: { ...state.transmission, remaining } }, `Alternative route recomputed: ${remaining.join(" → ")}`);
}

export function reduceSimulation(state: SimulationState, action: SimulationAction): SimulationState {
  const reject = (error: string) => log({ ...state, error }, error);
  const base = { ...state, error: null };
  switch (action.type) {
    case "reset": return log(createSimulationState(), "Entire simulation reset; counters cleared.");
    case "scenario": {
      const initial = createSimulationState();
      initial.nodes = initial.nodes.map((n) => ({ ...n, enabled: !(action.scenario !== "normal" && n.id === "B") && !(action.scenario === "partition" && n.id === "C") }));
      // Scenario changes retain session counters; explicit Reset clears them.
      return log({ ...initial, successful: state.successful, unsuccessful: state.unsuccessful, events: state.events, nextEvent: state.nextEvent }, `Scenario loaded: ${action.scenario}. Source A → destination F.`);
    }
    case "add-node": {
      const label = action.label.trim();
      if (!label || label.length > 32) return reject("Node name must contain 1–32 characters.");
      if (state.nodes.length >= 24) return reject("Simulation limit: 24 nodes. Remove a node before adding another.");
      const id = `N${state.nextId}`;
      return replan(log({ ...base, nextId: state.nextId + 1, nodes: [...state.nodes, { id, label, enabled: true, position: { x: 140 + (state.nodes.length % 4) * 230, y: 460 + Math.floor((state.nodes.length - 6) / 4) * 150 } }] }, `Node ${id} (${label}) added; connect it to join a route.`));
    }
    case "remove-node": {
      if (!state.nodes.some((n) => n.id === action.id)) return reject("Select an existing simulated node.");
      return replan(log({ ...base, nodes: state.nodes.filter((n) => n.id !== action.id), links: state.links.filter(([a, b]) => a !== action.id && b !== action.id), source: state.source === action.id ? "" : state.source, destination: state.destination === action.id ? "" : state.destination }, `Node ${action.id} removed with its simulated links.`));
    }
    case "toggle-node": {
      const node = state.nodes.find((n) => n.id === action.id);
      if (!node) return reject("Select an existing simulated node.");
      return replan(log({ ...base, nodes: state.nodes.map((n) => n.id === node.id ? { ...n, enabled: !n.enabled } : n) }, `Node ${node.id} ${node.enabled ? "disabled (failure)" : "restored"}.`));
    }
    case "move-node": return { ...base, nodes: state.nodes.map((n) => n.id === action.id ? { ...n, position: action.position } : n) };
    case "add-link": {
      if (action.from === action.to || !state.nodes.some((n) => n.id === action.from) || !state.nodes.some((n) => n.id === action.to)) return reject("Choose two different existing simulated nodes for a connection.");
      if (state.links.some(([a, b]) => simulationLinkId(a, b) === simulationLinkId(action.from, action.to))) return reject("That simulated connection already exists.");
      return replan(log({ ...base, links: [...state.links, [action.from, action.to]] }, `Connection ${action.from} ↔ ${action.to} created.`));
    }
    case "remove-link": return replan(log({ ...base, links: state.links.filter(([a, b]) => simulationLinkId(a, b) !== simulationLinkId(action.from, action.to)) }, `Connection ${action.from} ↔ ${action.to} removed.`));
    case "endpoints": {
      if (state.transmission.status === "in-transit") return reject("Wait for the simulated transmission before changing endpoints.");
      if (![action.source, action.destination].every((id) => state.nodes.some((n) => n.id === id && n.enabled)) || action.source === action.destination) return reject("Source and destination must be different active simulated nodes.");
      return log({ ...base, source: action.source, destination: action.destination, transmission: { status: "idle", content: "", remaining: [], traversed: [] } }, `Endpoints selected: ${action.source} → ${action.destination}.`);
    }
    case "send": {
      if (state.transmission.status === "in-transit") return reject("A simulated message is already in transit.");
      if (!action.content.trim() || action.content.length > 2000) return reject("Simulated message must contain 1–2000 characters.");
      if (!state.source || !state.destination || state.source === state.destination) return reject("Select different source and destination nodes.");
      const route = simulationRoute(state);
      const prepared = { ...base, transmission: { status: "in-transit" as const, content: action.content.trim(), remaining: route ?? [], traversed: route ? [route[0]!] : [] } };
      if (!route) return failed(prepared, "source or destination disabled, removed, or partitioned.");
      if (action.instant) return log({ ...prepared, successful: state.successful + 1, transmission: { ...prepared.transmission, status: "delivered", traversed: route, remaining: [] } }, `Delivered via ${route.join(" → ")} (${route.length - 1} hops; reduced-motion playback).`);
      return log(prepared, `Message dispatched: ${route.join(" → ")} (${route.length - 1} simulated hops).`);
    }
    case "tick": {
      if (state.transmission.status !== "in-transit") return state;
      const checked = replan(base);
      if (checked.transmission.status !== "in-transit") return checked;
      const [current, next, ...tail] = checked.transmission.remaining;
      if (!next) return log({ ...checked, successful: checked.successful + 1, transmission: { ...checked.transmission, status: "delivered", remaining: [] } }, "Delivered to the simulated destination.");
      const traversed = [...checked.transmission.traversed, next];
      const arrived = tail.length === 0;
      const advanced = log({ ...checked, successful: checked.successful + (arrived ? 1 : 0), transmission: { ...checked.transmission, traversed, remaining: arrived ? [] : [next, ...tail], status: arrived ? "delivered" : "in-transit" } }, `Hop ${current} → ${next}.`);
      return arrived ? log(advanced, `Delivered in ${traversed.length - 1} simulated hops.`) : advanced;
    }
  }
}

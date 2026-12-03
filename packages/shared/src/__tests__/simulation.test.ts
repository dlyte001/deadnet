import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { activeSimulationGraph, createSimulationState, reduceSimulation, simulationAlternatives, simulationRoute, type SimulationState } from "../logic/simulation.js";
const initial = createSimulationState;
function finish(state: SimulationState): SimulationState {
  for (let n = 0; n < 30 && state.transmission.status === "in-transit"; n++) state = reduceSimulation(state, { type: "tick" });
  return state;
}
describe("isolated simulation state", () => {
  it("starts with six virtual nodes, redundant routes and zero transmissions", () => {
    const state = initial();
    expect(state.nodes).toHaveLength(6);
    expect(simulationRoute(state)).toEqual(["A", "B", "D", "F"]);
    expect(simulationAlternatives(state).length).toBeGreaterThan(0);
    expect([state.successful, state.unsuccessful]).toEqual([0, 0]);
  });
  it("adds/removes nodes and associated links without mutating prior state", () => {
    const original = initial();
    const added = reduceSimulation(original, { type: "add-node", label: "Rescue" });
    expect(added.nodes.at(-1)).toMatchObject({ id: "N1", label: "Rescue", enabled: true });
    const linked = reduceSimulation(added, { type: "add-link", from: "A", to: "N1" });
    expect(linked.links).toContainEqual(["A", "N1"]);
    const removed = reduceSimulation(linked, { type: "remove-node", id: "N1" });
    expect(removed.nodes).toHaveLength(6);
    expect(removed.links).not.toContainEqual(["A", "N1"]);
    expect(original).toEqual(initial());
  });
  it("rejects duplicate/reversed, self and dangling links; removes selected links", () => {
    const state = initial();
    for (const [from, to] of [["B", "A"], ["A", "A"], ["A", "missing"]]) expect(reduceSimulation(state, { type: "add-link", from: from!, to: to! }).error).toBeTruthy();
    expect(reduceSimulation(state, { type: "remove-link", from: "B", to: "A" }).links).not.toContainEqual(["A", "B"]);
  });
  it("validates names, endpoints and payloads; removed endpoints cannot send", () => {
    const state = initial();
    expect(reduceSimulation(state, { type: "add-node", label: "  " }).error).toBeTruthy();
    for (const [source, destination] of [["A", "A"], ["missing", "F"]]) expect(reduceSimulation(state, { type: "endpoints", source: source!, destination: destination! }).error).toBeTruthy();
    expect(reduceSimulation(state, { type: "send", content: " " }).error).toBeTruthy();
    const disabled = reduceSimulation(state, { type: "toggle-node", id: "F" });
    expect(reduceSimulation(disabled, { type: "endpoints", source: "A", destination: "F" }).error).toBeTruthy();
    const removed = reduceSimulation(state, { type: "remove-node", id: "F" });
    expect(removed.destination).toBe("");
    expect(reduceSimulation(removed, { type: "send", content: "help" }).error).toBeTruthy();
  });
  it.each(["normal", "relay-failure", "partition"] as const)("demonstration scenario %s uses actual graph reachability", (scenario) => {
    const state = reduceSimulation(initial(), { type: "scenario", scenario });
    const result = finish(reduceSimulation(state, { type: "send", content: "Simulated supplies" }));
    expect(result.transmission.status).toBe(scenario === "partition" ? "undeliverable" : "delivered");
    expect([result.successful, result.unsuccessful]).toEqual(scenario === "partition" ? [0, 1] : [1, 0]);
    if (scenario === "relay-failure") expect(result.transmission.traversed).toEqual(["A", "C", "E", "F"]);
  });
  it("replans in-flight hops after a relay failure and restores individual nodes", () => {
    let state = reduceSimulation(initial(), { type: "send", content: "Virtual message" });
    state = reduceSimulation(state, { type: "toggle-node", id: "B" });
    expect(state.transmission.remaining).toEqual(["A", "C", "E", "F"]);
    expect(state.events.some((e) => e.message.includes("Alternative route recomputed"))).toBe(true);
    expect(finish(state).successful).toBe(1);
    state = reduceSimulation(state, { type: "toggle-node", id: "B" });
    expect(simulationRoute(state)).toEqual(["A", "B", "D", "F"]);
  });
  it("fails an in-flight transmission when its current relay is lost", () => {
    let state = reduceSimulation(initial(), { type: "send", content: "Virtual message" });
    state = reduceSimulation(state, { type: "tick" });
    expect(state.transmission.traversed).toEqual(["A", "B"]);
    state = reduceSimulation(state, { type: "toggle-node", id: "B" });
    expect(state.transmission.status).toBe("undeliverable");
    expect(state.unsuccessful).toBe(1);
    expect(finish(state).unsuccessful).toBe(1);
  });
  it("reduced-motion playback delivers instantly; reset restores all graph state", () => {
    const state = reduceSimulation(initial(), { type: "send", content: "Virtual message", instant: true });
    expect(state.transmission.status).toBe("delivered");
    expect(state.successful).toBe(1);
    const reset = reduceSimulation(state, { type: "reset" });
    expect(reset.nodes).toEqual(initial().nodes);
    expect(reset.links).toEqual(initial().links);
    expect([reset.successful, reset.unsuccessful, reset.source, reset.destination]).toEqual([0, 0, "A", "F"]);
    expect(reset.events.at(-1)?.message).toContain("reset");
  });
  it("Feature: deadnet, simulation state invariants — graph edits preserve valid references and simulation labels", () => {
    fc.assert(fc.property(fc.array(fc.record({ operation: fc.integer({ min: 0, max: 4 }), a: fc.integer({ min: 0, max: 5 }), b: fc.integer({ min: 0, max: 5 }) }), { maxLength: 100 }), (edits) => {
      let state = initial();
      for (const edit of edits) {
        const a = "ABCDEF"[edit.a]!, b = "ABCDEF"[edit.b]!;
        state = reduceSimulation(state, edit.operation === 0 ? { type: "toggle-node", id: a } : edit.operation === 1 ? { type: "remove-node", id: a } : edit.operation === 2 ? { type: "add-link", from: a, to: b } : edit.operation === 3 ? { type: "remove-link", from: a, to: b } : { type: "add-node", label: `Relay ${a}` });
        const ids = new Set(state.nodes.map((n) => n.id));
        expect(ids.size).toBe(state.nodes.length);
        for (const [from, to] of state.links) { expect(ids.has(from) && ids.has(to)).toBe(true); expect(from).not.toBe(to); }
        const graph = activeSimulationGraph(state);
        expect(graph.nodes.every((id) => state.nodes.some((n) => n.id === id && n.enabled))).toBe(true);
        expect(state.events.length).toBeLessThanOrEqual(80);
        expect(state.events.every((e) => e.message.startsWith("SIMULATED ·"))).toBe(true);
      }
    }), { numRuns: 100 });
  });
});

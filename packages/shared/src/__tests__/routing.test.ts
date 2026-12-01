/** Routing engine tests (Properties 8-10; Requirements 10.2-10.4).
 * SIMULATION ONLY: never presented as real physical mesh networking. */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { SimulationGraph } from "../logic/routing.js";
import {
  alternativeRoute,
  allRoutes,
  buildAdjacency,
  computeRoute,
  hasNode,
  isValidRoute,
} from "../logic/routing.js";

const nodeArb = fc.integer({ min: 0, max: 20 }).map((n) => `n${n}`);

const graphArb: fc.Arbitrary<SimulationGraph> = fc
  .uniqueArray(nodeArb, { minLength: 1, maxLength: 12 })
  .chain((nodes) => {
    const nodeSet = new Set(nodes);
    const maxEdges = (nodes.length * (nodes.length - 1)) / 2;
    return fc
      .uniqueArray(fc.record({ a: fc.constantFrom(...nodes), b: fc.constantFrom(...nodes) }), {
        selector: ({ a, b }) => (a < b ? `${a}|${b}` : `${b}|${a}`),
        maxLength: Math.min(maxEdges, 25),
      })
      .map((edges) => ({
        nodes,
        edges: (edges as Array<{ a: string; b: string }>)
          .filter(({ a, b }) => a !== b)
          .map(({ a, b }) => [a, b] as [string, string]),
      }))
      .filter((g) => nodeSet.size === g.nodes.length);
  });

describe("computeRoute (BFS shortest path)", () => {
  it("same source and destination returns a single-node route", () => {
    const graph: SimulationGraph = { nodes: ["a"], edges: [] };
    expect(computeRoute(graph, "a", "a")).toEqual(["a"]);
  });

  it("returns null for missing nodes", () => {
    const graph: SimulationGraph = {
      nodes: ["a", "b"],
      edges: [["a", "b"]],
    };
    expect(computeRoute(graph, "a", "zzz")).toBeNull();
    expect(computeRoute(graph, "zzz", "b")).toBeNull();
    expect(computeRoute(graph, "zzz", "yyy")).toBeNull();
  });

  it("returns null for unreachable destinations (disconnected nodes)", () => {
    const graph: SimulationGraph = {
      nodes: ["a", "b", "c", "d"],
      edges: [
        ["a", "b"],
        ["c", "d"],
      ],
    };
    expect(computeRoute(graph, "a", "d")).toBeNull();
    expect(computeRoute(graph, "c", "b")).toBeNull();
  });

  it("handles cyclic graphs without infinite loops", () => {
    const graph: SimulationGraph = {
      nodes: ["a", "b", "c", "d"],
      edges: [
        ["a", "b"],
        ["b", "c"],
        ["c", "a"],
        ["c", "d"],
      ],
    };
    const route = computeRoute(graph, "a", "d");
    expect(route).toEqual(["a", "c", "d"]);
    expect(isValidRoute(graph, route, "a", "d")).toBe(true);
  });

  it("every produced route is valid, simple and shortest (BFS level bound)", () => {
    fc.assert(
      fc.property(graphArb, nodeArb, nodeArb, (graph, from, to) => {
        fc.pre(hasNode(graph, from) && hasNode(graph, to));
        const route = computeRoute(graph, from, to);
        if (route === null) return; // disconnected: allowed
        expect(isValidRoute(graph, route, from, to)).toBe(true);
        // BFS: the route length is minimal — verify via allRoutes existence of
        // no strictly shorter route.
        const routes = allRoutes(graph, from, to, 50);
        if (routes.length > 0 && route.length > 1) {
          const shortest = Math.min(...routes.map((r) => r.length));
          expect(route.length).toBeLessThanOrEqual(shortest);
        }
      }),
      { numRuns: 200 },
    );
  });

  it("deterministic: identical inputs always produce the identical route", () => {
    fc.assert(
      fc.property(graphArb, nodeArb, nodeArb, (graph, from, to) => {
        fc.pre(hasNode(graph, from) && hasNode(graph, to));
        expect(computeRoute(graph, from, to)).toEqual(computeRoute(graph, from, to));
      }),
      { numRuns: 200 },
    );
  });

  it("route recomputation after node failure is deterministic and valid", () => {
    fc.assert(
      fc.property(graphArb, nodeArb, nodeArb, nodeArb, (graph, from, to, failed) => {
        fc.pre(hasNode(graph, from) && hasNode(graph, to) && failed !== from && failed !== to);
        const r1 = alternativeRoute(graph, from, to, failed);
        const r2 = alternativeRoute(graph, from, to, failed);
        expect(r1).toEqual(r2);
        if (r1 !== null) {
          const pruned: SimulationGraph = {
            nodes: graph.nodes.filter((n) => n !== failed),
            edges: graph.edges.filter(([a, b]) => a !== failed && b !== failed),
          };
          expect(isValidRoute(pruned, r1, from, to)).toBe(true);
          expect(r1).not.toContain(failed);
        }
      }),
      { numRuns: 200 },
    );
  });

  it("alternative route returns null when the failed node is an endpoint", () => {
    const graph: SimulationGraph = {
      nodes: ["a", "b", "c"],
      edges: [
        ["a", "b"],
        ["b", "c"],
      ],
    };
    expect(alternativeRoute(graph, "a", "c", "a")).toBeNull();
    expect(alternativeRoute(graph, "a", "c", "c")).toBeNull();
  });
});

describe("buildAdjacency", () => {
  it("ignores edges referencing unknown nodes", () => {
    const adjacency = buildAdjacency({
      nodes: ["a"],
      edges: [
        ["a", "ghost"],
        ["ghost", "a"],
      ],
    });
    expect(adjacency.get("a")).toEqual([]);
  });

  it("is symmetric for undirected graphs", () => {
    fc.assert(
      fc.property(graphArb, (graph) => {
        const adjacency = buildAdjacency(graph);
        for (const [a, b] of graph.edges) {
          expect(adjacency.get(a)).toContain(b);
          expect(adjacency.get(b)).toContain(a);
        }
      }),
      { numRuns: 150 },
    );
  });
});

describe("allRoutes", () => {
  it("returns the direct and alternative routes", () => {
    const graph: SimulationGraph = {
      nodes: ["a", "b", "c"],
      edges: [
        ["a", "c"],
        ["a", "b"],
        ["b", "c"],
      ],
    };
    const routes = allRoutes(graph, "a", "c", 10);
    expect(routes).toContainEqual(["a", "c"]);
    expect(routes).toContainEqual(["a", "b", "c"]);
  });
});

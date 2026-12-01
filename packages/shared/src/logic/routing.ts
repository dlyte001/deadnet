/**
 * Simulation routing engine (Requirements 10.2-10.4).
 *
 * DETERMINISTIC breadth-first search over an undirected simulation graph.
 * This module is used EXCLUSIVELY by the Survival Simulator. It models a
 * simulated multi-hop network and must NEVER be represented as real
 * physical mesh networking (Requirement 19.4).
 */

export interface SimulationGraph {
  nodes: string[];
  edges: Array<[string, string]>;
}

/** Deterministic adjacency map (sorted neighbour iteration). */
export function buildAdjacency(graph: SimulationGraph): Map<string, string[]> {
  const adjacency = new Map<string, string[]>();
  for (const node of graph.nodes) {
    adjacency.set(node, []);
  }
  for (const [a, b] of graph.edges) {
    if (!adjacency.has(a) || !adjacency.has(b)) continue; // ignore dangling edges
    adjacency.get(a)!.push(b);
    adjacency.get(b)!.push(a);
  }
  for (const neighbours of adjacency.values()) {
    neighbours.sort();
  }
  return adjacency;
}

export function hasNode(graph: SimulationGraph, node: string): boolean {
  return graph.nodes.includes(node);
}

/**
 * Shortest path from `from` to `to` via BFS.
 * - Returns [from] when from === to (both must exist).
 * - Returns null for missing nodes, unreachable destinations, or
 *   identical-but-nonexistent nodes.
 * - Deterministic: neighbour iteration is sorted, so the same graph and
 *   endpoints always produce the same path.
 */
export function computeRoute(
  graph: SimulationGraph,
  from: string,
  to: string,
): string[] | null {
  if (!hasNode(graph, from) || !hasNode(graph, to)) return null;
  if (from === to) return [from];

  const adjacency = buildAdjacency(graph);
  const queue: string[] = [from];
  const parent = new Map<string, string | null>([[from, null]]);
  const visited = new Set<string>([from]);

  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const neighbour of adjacency.get(current) ?? []) {
      if (visited.has(neighbour)) continue;
      visited.add(neighbour);
      parent.set(neighbour, current);
      if (neighbour === to) {
        // Reconstruct
        const path: string[] = [to];
        let step: string | null = current;
        while (step !== null && step !== from) {
          path.unshift(step);
          step = parent.get(step) ?? null;
        }
        path.unshift(from);
        return path;
      }
      queue.push(neighbour);
    }
  }
  return null;
}

/**
 * Alternative route: recompute the shortest path on a graph with one node
 * (or edge) removed. Returns null when no alternative exists.
 */
export function alternativeRoute(
  graph: SimulationGraph,
  from: string,
  to: string,
  failedNode: string,
): string[] | null {
  if (failedNode === from || failedNode === to) return null;
  const pruned: SimulationGraph = {
    nodes: graph.nodes.filter((n) => n !== failedNode),
    edges: graph.edges.filter(
      ([a, b]) => a !== failedNode && b !== failedNode,
    ),
  };
  return computeRoute(pruned, from, to);
}

/**
 * All deterministic distinct simple routes from `from` to `to` via iterative
 * deepening DFS (bounded). Used to show alternative routes in the simulator.
 */
export function allRoutes(
  graph: SimulationGraph,
  from: string,
  to: string,
  maxRoutes = 5,
): string[][] {
  if (!hasNode(graph, from) || !hasNode(graph, to)) return [];
  if (from === to) return [[from]];
  const adjacency = buildAdjacency(graph);
  const results: string[][] = [];
  const stack: string[][] = [[from]];
  while (stack.length > 0 && results.length < maxRoutes) {
    const path = stack.pop()!;
    const last = path[path.length - 1]!;
    for (const neighbour of [...adjacency.get(last) ?? []].reverse()) {
      if (path.includes(neighbour)) continue;
      const extended = [...path, neighbour];
      if (neighbour === to) {
        results.push(extended);
      } else if (results.length + stack.length < 200) {
        stack.push(extended);
      }
    }
  }
  return results;
}

/**
 * Validity check for a computed route: path exists, endpoints match,
 * no repeated nodes, and every consecutive pair is a real edge.
 */
export function isValidRoute(
  graph: SimulationGraph,
  route: string[] | null,
  from: string,
  to: string,
): boolean {
  if (route === null) return false;
  if (route[0] !== from || route[route.length - 1] !== to) return false;
  if (new Set(route).size !== route.length) return false;
  for (const node of route) {
    if (!hasNode(graph, node)) return false;
  }
  for (let i = 0; i < route.length - 1; i++) {
    const a = route[i]!;
    const b = route[i + 1]!;
    const connected = graph.edges.some(
      ([e1, e2]) => (e1 === a && e2 === b) || (e1 === b && e2 === a),
    );
    if (!connected) return false;
  }
  return true;
}

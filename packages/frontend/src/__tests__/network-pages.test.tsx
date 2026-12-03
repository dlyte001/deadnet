// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import type { AppStore } from "../state/store.js";
import { NetworkMap } from "../pages/NetworkMap.js";
import { SurvivalSimulator } from "../pages/SurvivalSimulator.js";
import { readFileSync } from "node:fs";

const mocks = vi.hoisted(() => ({ current: {} as AppStore }));
vi.mock("../state/store.js", () => ({ useApp: () => mocks.current }));
// jsdom tests UI actions and graph inputs. Chrome verifies actual React Flow geometry.
vi.mock("@xyflow/react", async () => {
  const { useState } = await import("react");
  return ({
  ReactFlow: ({ nodes, onNodeClick, children, ...props }: { nodes: Array<{ id: string; data: { label: string; kind: string } }>; onNodeClick: (event: unknown, node: unknown) => void; children: ReactNode; "aria-label": string }) => <div role="application" aria-label={props["aria-label"]}>{nodes.map((node) => <button key={node.id} onClick={() => onNodeClick({}, node)}>{node.data.kind === "simulated" ? "Simulated " : "Real "}{node.data.label}</button>)}{children}</div>,
  Background: () => <div />,
  Controls: () => <div><button aria-label="Zoom in">+</button><button aria-label="Zoom out">−</button><button aria-label="Fit view">Fit</button></div>,
  Handle: () => null, Position: { Left: "left", Right: "right" },
  useNodesState: (initial: unknown[]) => { const [nodes, setNodes] = useState(initial); return [nodes, setNodes, () => {}]; },
  useNodesInitialized: () => false, useReactFlow: () => ({ fitView: () => {} }),
  BaseEdge: () => null, getBezierPath: () => ["", 0, 0],
}); });
beforeEach(() => {
  const noop = vi.fn(async () => {});
  mocks.current = {
    phase: "connected", serverReachable: true, presenceStatus: "ready", presenceError: null, backendUrl: "http://localhost:4000", devices: [{ deviceId: "device01", username: "One", connected: true }, { deviceId: "device02", username: "Offline", connected: false }], identity: null, stats: null, refreshDevices: noop, refreshStats: noop,
  } as unknown as AppStore;
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe("live map", () => {
  it("renders genuine connected devices, selection details and the server-mediated legend", () => {
    render(<NetworkMap />);
    expect(screen.getByRole("button", { name: "Real One" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Real Offline" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Real One" }));
    expect(screen.getByText("device01")).toBeTruthy();
    expect(screen.getByText(/Solid line: server-mediated session/)).toBeTruthy();
    expect(screen.getByText(/Simulated nodes are not physical devices/)).toBeTruthy();
    expect(screen.getByText(/LAN address not discovered/)).toBeTruthy();
  });
  it("provides distinct loading, empty, error, and disconnected states", () => {
    mocks.current.presenceStatus = "loading";
    const view = render(<NetworkMap />);
    expect(screen.getByText(/Loading authenticated presence/)).toBeTruthy();
    mocks.current.presenceStatus = "ready"; mocks.current.devices = [];
    view.rerender(<NetworkMap />); expect(screen.getByText(/No connected authenticated devices/)).toBeTruthy();
    mocks.current.presenceStatus = "error"; mocks.current.presenceError = "Presence request failed";
    view.rerender(<NetworkMap />); expect(screen.getByRole("alert").textContent).toContain("Presence request failed");
    mocks.current.phase = "server-unreachable"; mocks.current.devices = [{ deviceId: "cached", username: "Cached", connected: true }];
    view.rerender(<NetworkMap />); expect(screen.getByText(/Live device presence cannot be verified/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Real Cached" })).toBeNull();
  });
  it("validates configured LAN address and copies it, with clipboard fallback", async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    render(<NetworkMap />);
    fireEvent.change(screen.getByLabelText("Configured LAN sharing address"), { target: { value: "http://localhost:4000" } });
    expect(screen.getByRole("alert").textContent).toContain("not localhost");
    fireEvent.change(screen.getByLabelText("Configured LAN sharing address"), { target: { value: "http://192.168.1.20:4000" } });
    fireEvent.click(screen.getByRole("button", { name: "Copy address" }));
    expect(await screen.findByText("Address copied")).toBeTruthy();
    expect(writeText).toHaveBeenCalledWith("http://192.168.1.20:4000");
    writeText.mockRejectedValueOnce(new Error("HTTP origin"));
    fireEvent.click(screen.getByRole("button", { name: "Copy address" }));
    expect(await screen.findByText(/Clipboard unavailable/)).toBeTruthy();
  });
});

describe("local simulator", () => {
  it("supports scenarios A, B, C and recalculates route/hop metrics", () => {
    render(<SurvivalSimulator />);
    expect(screen.getByTestId("simulation-route").textContent).toBe("A → B → D → F");
    expect(screen.getByTestId("simulation-hops").textContent).toBe("3");
    fireEvent.click(screen.getByRole("button", { name: "B · Relay failure" }));
    expect(screen.getByTestId("simulation-route").textContent).toBe("A → C → E → F");
    fireEvent.click(screen.getByRole("button", { name: "C · Network partition" }));
    expect(screen.getByTestId("simulation-route").textContent).toBe("No available route");
    fireEvent.click(screen.getByRole("button", { name: "Send simulated message" }));
    expect(screen.getByTestId("simulation-outcome").textContent).toBe("Undeliverable");
    expect(within(screen.getByRole("list", { name: "Simulation event log" })).getByText(/Undeliverable/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reset simulation" }));
    expect(screen.getByTestId("simulation-route").textContent).toBe("A → B → D → F");
    expect(screen.getByTestId("simulation-outcome").textContent).toBe("Ready");
  });
  it("adds/removes a node and links, and restores a failed relay", () => {
    render(<SurvivalSimulator />);
    fireEvent.change(screen.getByLabelText("New simulated node name"), { target: { value: "Rescue" } });
    fireEvent.click(screen.getByRole("button", { name: "Add simulated node" }));
    expect(screen.getByRole("button", { name: "Simulated N1 · Rescue" })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Simulated connection to"), { target: { value: "N1" } });
    fireEvent.click(screen.getByRole("button", { name: "Create simulated link" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove simulated link A N1" }));
    expect(screen.queryByRole("button", { name: "Remove simulated link A N1" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Remove node" }));
    expect(screen.queryByRole("button", { name: "Simulated N1 · Rescue" })).toBeNull();
    fireEvent.change(screen.getByLabelText("Selected simulated node"), { target: { value: "B" } });
    fireEvent.click(screen.getByRole("button", { name: "Disable node" }));
    expect(screen.getByTestId("simulation-route").textContent).toBe("A → C → E → F");
    fireEvent.click(screen.getByRole("button", { name: "Restore node" }));
    expect(screen.getByTestId("simulation-route").textContent).toBe("A → B → D → F");
  });
  it("animates hops to delivery entirely offline without calling transport or persistence", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const storageSpy = vi.spyOn(Storage.prototype, "setItem");
    vi.useFakeTimers();
    render(<SurvivalSimulator />);
    fireEvent.click(screen.getByRole("button", { name: "Send simulated message" }));
    expect(screen.getByTestId("simulation-outcome").textContent).toBe("In transit");
    const { act } = await import("@testing-library/react");
    for (let i = 0; i < 3; i++) await act(() => vi.advanceTimersByTimeAsync(600));
    expect(screen.getByTestId("simulation-outcome").textContent).toBe("Delivered");
    expect(fetchSpy).not.toHaveBeenCalled(); expect(storageSpy).not.toHaveBeenCalled();
    const source = readFileSync("packages/frontend/src/pages/SurvivalSimulator.tsx", "utf8") + readFileSync("packages/shared/src/logic/simulation.ts", "utf8");
    expect(source).not.toMatch(/from ["'].*(?:socket|outbox|sync|db|api|state\/store)/);
  });
  it("honors reduced motion and exposes responsive zoom/fit controls", () => {
    vi.spyOn(window, "matchMedia").mockReturnValue({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() } as unknown as MediaQueryList);
    render(<SurvivalSimulator />);
    fireEvent.click(screen.getByRole("button", { name: "Send simulated message" }));
    expect(screen.getByTestId("simulation-outcome").textContent).toBe("Delivered");
    for (const name of ["Zoom in", "Zoom out", "Fit view"]) expect(screen.getByRole("button", { name })).toBeTruthy();
    expect(screen.getByText(/Reduced motion: instant/)).toBeTruthy();
    expect(readFileSync("packages/frontend/src/index.css", "utf8")).toContain("@media (max-width: 768px) { .network-canvas { height: 390px; }");
  });
});

// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import fc from "fast-check";
import type { AppStore, SosAlert } from "../state/store.js";
import { AppShell } from "../components/AppShell.js";
import { StateChip, PrototypeLabel, EmptyState, ErrorState, Modal } from "../components/ui.js";
import { Messages, MessageRow } from "../pages/Messages.js";
import { RegisterScreen } from "../pages/Register.js";
import { Settings } from "../pages/Settings.js";
import { SosCentre } from "../pages/SosCentre.js";
import { Overview } from "../pages/Overview.js";
import { Application } from "../App.js";
import { message } from "./fixtures.js";
import { readFileSync } from "node:fs";

const { state } = vi.hoisted(() => ({ state: { current: {} as AppStore } }));
vi.mock("../state/store.js", () => ({ useApp: () => state.current, AppProvider: ({ children }: { children: unknown }) => children }));
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
function setup(overrides: Partial<AppStore> = {}) {
  const noop = vi.fn(async () => {});
  state.current = {
    phase: "connected", error: null, serverReachable: true, sessionMessages: 0, presenceStatus: "ready", presenceError: null, backendUrl: "http://localhost:4000", identity: { deviceId: "device01", token: "secret", username: "One", registeredAt: new Date().toISOString(), authFailures: 0 },
    messages: new Map(), channels: [{ channelId: "general", name: "general", joined: true, isDefault: true, memberCount: 2, description: "" }], devices: [{ deviceId: "device02", username: "Two", connected: true }], sosAlerts: [], stats: null, outbox: [], username: "One", browserOnline: true,
    setBackendUrl: noop, register: noop, resetIdentity: vi.fn(async () => {}), composeMessage: noop, composeSos: noop, retryOutboxEntry: noop, removeOutboxEntry: noop, acknowledgeSos: noop, refreshDevices: noop, refreshChannels: noop, refreshStats: noop, joinChannel: noop, leaveChannel: noop, createChannel: noop, changeUsername: noop, ...overrides,
  };
  return state.current;
}
function alert(n: number): SosAlert {
  return { ...message(n, "sos:global"), sequenceNumber: n, serverTimestamp: new Date().toISOString(), severity: "critical", manualSeverity: "critical", classification: { source: "none", severity: "unknown", category: "unknown", manualOverride: true, requiresHumanReview: true }, acknowledged: false, acknowledgedCount: 0, humanAcknowledgedByMe: false };
}

describe("command centre UI", () => {
  it("renders status palette, prototype, empty, error and modal", () => {
    render(<><StateChip status="delivered" /><PrototypeLabel /><EmptyState message="Empty" /><ErrorState message="Failed" /><Modal open title="Confirm" onClose={vi.fn()}>Body</Modal></>);
    expect(screen.getByText("delivered").className).toContain("text-connected");
    expect(screen.getByText(/Experimental prototype/).className).toContain("text-emergency");
    expect(screen.getByRole("dialog").textContent).toContain("Body");
    expect(screen.getByRole("alert").textContent).toBe("Failed");
  });
  it.each([767, 768, 769])("navigation at %ipx honors mobile <=768 and desktop >768", (width) => {
    setup(); Object.defineProperty(window, "innerWidth", { value: width, configurable: true });
    const navigate = vi.fn();
    const { container } = render(<AppShell page="overview" onNavigate={navigate}>Content</AppShell>);
    expect(readFileSync("packages/frontend/tailwind.config.js", "utf8")).toContain('md: "769px"');
    expect(container.querySelector("aside")?.className).toContain("hidden");
    expect(container.querySelector("aside")?.className).toContain("md:flex");
    expect(screen.getByRole("button", { name: "Open menu" }).className).toContain("md:hidden");
    fireEvent.click(screen.getByRole("button", { name: "Open menu" }));
    const navs = screen.getAllByRole("navigation");
    expect(navs).toHaveLength(2);
    fireEvent.click(navs[1]!.querySelectorAll("button")[1]!);
    expect(navigate).toHaveBeenCalledWith("messages");
    expect(screen.queryByLabelText("Close menu")).toBeNull();
  });
  it.each(["", "   ", "a".repeat(33)])("registration rejects invalid username %j", async (name) => {
    const app = setup({ identity: null, phase: "registering" }); render(<RegisterScreen />);
    fireEvent.change(screen.getByLabelText("Username"), { target: { value: name } });
    fireEvent.click(screen.getByRole("button", { name: "Connect to network" }));
    expect(await screen.findByRole("alert")).toBeTruthy(); expect(app.register).not.toHaveBeenCalled();
  });
  it("registration submits trimmed name and three auth failures offer reset", async () => {
    const app = setup(); const view = render(<RegisterScreen />);
    fireEvent.change(screen.getByLabelText("Username"), { target: { value: " Survivor " } });
    fireEvent.click(screen.getByRole("button", { name: "Connect to network" }));
    expect(app.register).toHaveBeenCalledWith("Survivor");
    app.phase = "auth-failed"; app.identity!.authFailures = 3; view.rerender(<RegisterScreen />);
    fireEvent.click(screen.getByRole("button", { name: /Reset identity/ })); expect(app.resetIdentity).toHaveBeenCalled();
  });
  it("stored identity bypasses registration and all seven routes resolve", () => {
    setup(); window.location.hash = "overview"; const view = render(<Application />);
    expect(screen.queryByLabelText("Username")).toBeNull();
    for (const [id, text] of [["messages", "Conversations"], ["sos", "SOS CENTRE"], ["settings", "SETTINGS"], ["network-map", "NETWORK MAP"], ["intelligence", "EMERGENCY INTELLIGENCE"], ["simulator", "SURVIVAL SIMULATOR"]]) {
      window.location.hash = id!; fireEvent(window, new HashChangeEvent("hashchange"));
      view.rerender(<Application />); expect(screen.getByText(text!)).toBeTruthy();
    }
  });
  it("offline composer remains usable and device click selects canonical DM", async () => {
    const app = setup({ phase: "server-unreachable" }); render(<Messages />);
    const composer = screen.getByRole("textbox");
    fireEvent.change(composer, { target: { value: "Offline help" } }); fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(app.composeMessage).toHaveBeenCalledWith("channel:general", "channel", "Offline help");
    fireEvent.click(screen.getByRole("button", { name: "Two (direct)" }));
    fireEvent.change(composer, { target: { value: "Private help" } }); fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(app.composeMessage).toHaveBeenCalledWith("dm:device01:device02", "dm", "Private help");
  });
  it("shows delivery counts and status changes", () => {
    const view = render(<MessageRow sender="One" content="Help" timestamp={new Date().toISOString()} mine status="queued" />);
    expect(screen.getByText("queued")).toBeTruthy();
    view.rerender(<MessageRow sender="One" content="Help" timestamp={new Date().toISOString()} mine status="delivered" deliveredCount={1} recipientCount={2} />);
    expect(screen.getByText("1/2 delivered")).toBeTruthy();
  });
  it("Feature: deadnet, Property 14 — generated hostile content stays literal", () => {
    fc.assert(fc.property(fc.string({ maxLength: 500 }), (generated) => {
      const content = `<script>alert(1)</script><img src=x onerror=alert(2)> use <n> ${generated}`;
      const { container, unmount } = render(<MessageRow sender="Sender" content={content} timestamp={new Date().toISOString()} mine={false} status="sent" />);
      expect(container.querySelector("p")?.textContent).toBe(content);
      expect(container.querySelector("script,img,[onerror]" )).toBeNull(); unmount();
    }), { numRuns: 100 });
  });
  it("SOS list orders by sequence and offers human acknowledgement", () => {
    const app = setup({ sosAlerts: [alert(3), alert(1), alert(2)] }); const { container } = render(<SosCentre />);
    expect([...container.querySelectorAll("li p")].map((el) => el.textContent)).toEqual(["message 1", "message 2", "message 3"]);
    fireEvent.click(screen.getAllByRole("button", { name: /Acknowledge \(human/ })[0]!);
    expect(app.acknowledgeSos).toHaveBeenCalledWith("message-1");
    expect(screen.getByText("3 unacknowledged critical alerts")).toBeTruthy();
  });
  it("settings updates username, normalizes backend origin, and confirms reset", async () => {
    const app = setup(); render(<Settings />);
    fireEvent.change(screen.getByLabelText("Change callsign"), { target: { value: "New" } }); fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await vi.waitFor(() => expect(app.changeUsername).toHaveBeenCalledWith("New"));
    fireEvent.change(screen.getByLabelText("Backend address"), { target: { value: "http://192.168.1.20:4000/path/" } }); fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(app.setBackendUrl).toHaveBeenCalledWith("http://192.168.1.20:4000");
    fireEvent.click(screen.getByRole("button", { name: "Reset identity and local data" })); expect(app.resetIdentity).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Reset everything" })); expect(app.resetIdentity).toHaveBeenCalled();
  });
  it("dashboard reacts to state and keeps internet unverified when browser is online", () => {
    setup({ sosAlerts: [alert(1)] }); render(<Overview />);
    expect(screen.getByText("UNKNOWN / UNVERIFIED")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("message 1");
    expect(state.current.refreshStats).toHaveBeenCalled();
  });
});


it.each(["message", "sos"])("preserves a newer %s draft when an earlier send finishes", async (kind) => {
  let resolve!: () => void;
  const pending = vi.fn(() => new Promise<void>((done) => { resolve = done; }));
  setup(kind === "message" ? { composeMessage: pending } : { composeSos: pending });
  render(kind === "message" ? <Messages /> : <SosCentre />);
  const composer = screen.getByRole("textbox");
  fireEvent.change(composer, { target: { value: "First draft" } });
  fireEvent.click(screen.getByRole("button", { name: kind === "message" ? "Send" : "Send SOS broadcast" }));
  if (kind === "sos") fireEvent.click(screen.getByRole("button", { name: "Confirm and send" }));
  expect(pending).toHaveBeenCalledTimes(1);
  fireEvent.change(composer, { target: { value: "Next draft while awaiting confirmation" } });
  await act(async () => { resolve(); });
  expect((composer as HTMLTextAreaElement).value).toBe("Next draft while awaiting confirmation");
});

it("labels hosted demonstrations and hides unavailable intelligence from navigation", () => {
  setup({ stats: { devices: 1, connectedDevices: 1, channels: 1, messages: 0, sosBroadcasts: 0, unacknowledgedCriticalSos: 0, deploymentMode: "hosted", localServer: { host: "example.test", port: 443, protocol: "https" }, uptimeSeconds: 1 } });
  render(<AppShell page="overview" onNavigate={vi.fn()}>Content</AppShell>);
  expect(screen.getByRole("note").textContent).toContain("fictional data only");
  expect(screen.getByRole("note").textContent).toContain("identities, messages and server history may reset");
  expect(screen.queryByRole("button", { name: /Emergency Intelligence/ })).toBeNull();
});

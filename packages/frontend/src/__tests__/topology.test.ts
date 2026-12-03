import { describe, expect, it } from "vitest";
import { applyPresenceEvent, realTopology, serverAddress, shortDeviceId } from "../lib/topology.js";
const devices = [
  { deviceId: "device01", username: "One", connected: true },
  { deviceId: "device02", username: "Two", connected: false },
  { deviceId: "device03", username: "Three", connected: true },
];
describe("real topology from authenticated presence", () => {
  it("draws connected devices only and every link terminates at the real server", () => {
    const graph = realTopology([...devices, devices[0]!], true);
    expect(graph.devices.map((d) => d.deviceId)).toEqual(["device01", "device03"]);
    expect(graph.edges).toHaveLength(2);
    expect(graph.edges.every((edge) => edge.source === "deadnet-server" && edge.target.startsWith("device-"))).toBe(true);
    expect(realTopology(devices, false)).toEqual({ devices: [], edges: [] });
  });
  it("connect/disconnect events upsert once and never invent unknown disconnected devices", () => {
    let state = applyPresenceEvent(devices, { deviceId: "device02", username: "Renamed" }, true);
    state = applyPresenceEvent(state, { deviceId: "device02", username: "Renamed" }, true);
    expect(realTopology(state, true).devices).toHaveLength(3);
    state = applyPresenceEvent(state, { deviceId: "device01" }, false);
    expect(realTopology(state, true).devices.map((d) => d.deviceId)).toEqual(["device02", "device03"]);
    expect(applyPresenceEvent(state, { deviceId: "unknown" }, false)).toEqual(state);
  });
  it.each(["http://localhost:4000", "http://127.0.0.1:4000", "http://0.0.0.0:4000", "http://[::]:4000", "http://[::1]:4000"])("does not advertise %s as a discovered LAN address", (url) => {
    const info = serverAddress(url, { host: "0.0.0.0", port: 4000, protocol: "http" });
    expect(info.address).toBeNull(); expect(info.explanation).toContain("LAN address not discovered");
  });
  it("reports configured reachable-looking addresses honestly without claiming discovery", () => {
    expect(serverAddress("http://192.168.1.12:4000")).toMatchObject({ address: "http://192.168.1.12:4000" });
    expect(serverAddress("https://deadnet.example").explanation).toContain("unverified");
    expect(serverAddress("http://localhost:5173", { host: "192.168.1.12", protocol: "http", port: 4000 }).address).toBe("http://192.168.1.12:4000");
    expect(shortDeviceId("abcdefghijklmno")).toBe("abcdef…lmno");
  });
});

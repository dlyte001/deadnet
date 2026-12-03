/** Presentation model for authenticated server presence, never inferred peer links. */
import type { DeviceSummary, StatsResponse } from "./api.js";

export type PresenceEvent = { deviceId: string; username?: string };
export function applyPresenceEvent(devices: DeviceSummary[], event: PresenceEvent, connected: boolean): DeviceSummary[] {
  const previous = devices.find((d) => d.deviceId === event.deviceId);
  if (!previous && !connected) return devices;
  const device = { deviceId: event.deviceId, username: event.username ?? previous?.username ?? "Unnamed device", connected };
  return [...devices.filter((d) => d.deviceId !== event.deviceId), device];
}
export function realTopology(devices: DeviceSummary[], available: boolean) {
  const connected = available ? [...new Map(devices.filter((d) => d.connected).map((d) => [d.deviceId, d])).values()].sort((a, b) => a.deviceId.localeCompare(b.deviceId)) : [];
  return {
    devices: connected,
    edges: connected.map((device) => ({ id: `server-to-${device.deviceId}`, source: "deadnet-server", target: `device-${device.deviceId}` })),
  };
}
export function shortDeviceId(id: string): string { return id.length <= 12 ? id : `${id.slice(0, 6)}…${id.slice(-4)}`; }
function shareable(hostname: string): boolean {
  return !["localhost", "127.0.0.1", "0.0.0.0", "[::]", "[::1]", "::", "::1"].includes(hostname) && !hostname.startsWith("127.") && !hostname.endsWith(".localhost");
}
export function serverAddress(backendUrl: string, server?: StatsResponse["localServer"]): { address: string | null; explanation: string } {
  const selected = new URL(backendUrl);
  if (shareable(selected.hostname)) return { address: selected.origin, explanation: "Selected backend address. Reachability from another device is unverified." };
  if (server && shareable(server.host)) {
    const host = server.host.includes(":") ? `[${server.host}]` : server.host;
    return { address: `${server.protocol}://${host}:${server.port}`, explanation: "Configured server address. Reachability from another device is unverified." };
  }
  return { address: null, explanation: "LAN address not discovered. On the server, find its Wi-Fi/Ethernet IPv4 address in network settings (or run ip addr). Open http://<LAN-IP>:<PORT> on the same LAN, with HOST=0.0.0.0. A wildcard or localhost address cannot be shared with other devices." };
}

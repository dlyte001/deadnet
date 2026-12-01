/**
 * Multi-socket presence tracking (Requirements 2.11, 9.x).
 * A device is disconnected only after its LAST active socket closes.
 */
export class PresenceTracker {
  private readonly sockets = new Map<string, Set<string>>();
  private readonly connected = new Set<string>();

  addSocket(deviceId: string, socketId: string): boolean {
    let set = this.sockets.get(deviceId);
    const firstConnection = set === undefined || set.size === 0;
    if (!set) {
      set = new Set();
      this.sockets.set(deviceId, set);
    }
    set.add(socketId);
    if (firstConnection) this.connected.add(deviceId);
    return firstConnection;
  }

  removeSocket(deviceId: string, socketId: string): boolean {
    const set = this.sockets.get(deviceId);
    if (!set) return false;
    set.delete(socketId);
    if (set.size === 0) {
      this.sockets.delete(deviceId);
      this.connected.delete(deviceId);
      return true; // last socket closed → device disconnected
    }
    return false;
  }

  isConnected(deviceId: string): boolean {
    return this.connected.has(deviceId);
  }

  socketIds(deviceId: string): string[] {
    return [...(this.sockets.get(deviceId) ?? [])];
  }

  connectedCount(): number {
    return this.connected.size;
  }

  connectedDevices(): string[] {
    return [...this.connected];
  }
}

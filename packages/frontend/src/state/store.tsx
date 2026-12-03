/**
 * Application state: connection, identity, messages, channels, devices,
 * SOS broadcasts, statistics. Real data only — nothing fabricated.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { Socket } from "socket.io-client";
import type { Message, SosBroadcast, StreamId } from "@deadnet/shared";
import { SOS_GLOBAL_STREAM, mergeDeliveryState } from "@deadnet/shared";
import { api, type ChannelSummary, type DeviceSummary, type StatsResponse } from "../lib/api.js";
import {
  clearInstanceData,
  openDeadnetDb,
  type DeviceIdentity,
  type OutboxEntry,
} from "../lib/db.js";
import { emitWithAck, connectSocket, type MessageStatusEvent, type SosNewEvent, type SosAcknowledgedEvent } from "../lib/socket.js";
import { AckEngine, OutboxEngine } from "../lib/outbox.js";
import { persistMessages, SyncClient } from "../lib/sync.js";
import { applyPresenceEvent, type PresenceEvent } from "../lib/topology.js";
import { loadBackendUrl, saveBackendUrl } from "../lib/config.js";

export type ConnectionPhase =
  | "booting"
  | "registering"
  | "connecting"
  | "connected"
  | "auth-failed"
  | "server-unreachable";

export interface SosAlert extends SosBroadcast {
  acknowledged: boolean;
  acknowledgedCount: number;
  humanAcknowledgedByMe: boolean;
}

export interface AppStore {
  phase: ConnectionPhase;
  error: string | null;
  serverReachable: boolean;
  sessionMessages: number;
  backendUrl: string;
  identity: DeviceIdentity | null;
  messages: Map<StreamId, Message[]>;
  channels: ChannelSummary[];
  devices: DeviceSummary[];
  presenceStatus: "loading" | "ready" | "error";
  presenceError: string | null;
  sosAlerts: SosAlert[];
  stats: StatsResponse | null;
  outbox: OutboxEntry[];
  username: string;
  /** Browser network status — informational only (never trusted). */
  browserOnline: boolean;
  setBackendUrl: (url: string) => Promise<void>;
  register: (username: string, registrationCode?: string) => Promise<void>;
  resetIdentity: () => Promise<void>;
  composeMessage: (streamId: StreamId, kind: "channel" | "dm", content: string) => Promise<void>;
  composeSos: (content: string, severity: "info" | "warning" | "critical" | "life-threatening") => Promise<void>;
  retryOutboxEntry: (id: string) => Promise<void>;
  removeOutboxEntry: (id: string) => Promise<void>;
  acknowledgeSos: (broadcastId: string) => Promise<void>;
  refreshDevices: () => Promise<void>;
  refreshChannels: () => Promise<void>;
  refreshStats: () => Promise<void>;
  joinChannel: (channelId: string) => Promise<void>;
  leaveChannel: (channelId: string) => Promise<void>;
  createChannel: (name: string, description: string) => Promise<void>;
  changeUsername: (username: string) => Promise<void>;
}

const StoreContext = createContext<AppStore | null>(null);

const AUTH_FAILURE_LIMIT = 3;

export function AppProvider({ children }: { children: ReactNode }) {
  const [error, setError] = useState<string | null>(null);
  const sessionSent = useRef(new Set<string>());
  const [sessionMessages, setSessionMessages] = useState(0);
  const [serverReachable, setServerReachable] = useState(false);
  const [phase, setPhase] = useState<ConnectionPhase>("booting");
  const [backendUrl, setBackendUrlState] = useState(() => loadBackendUrl());
  const backendRef = useRef(backendUrl);
  backendRef.current = backendUrl;
  const [identity, setIdentity] = useState<DeviceIdentity | null>(null);
  const [messages, setMessages] = useState<Map<StreamId, Message[]>>(new Map());
  const [channels, setChannels] = useState<ChannelSummary[]>([]);
  const [devices, setDevices] = useState<DeviceSummary[]>([]);
  const [presenceStatus, setPresenceStatus] = useState<"loading" | "ready" | "error">("loading");
  const [presenceError, setPresenceError] = useState<string | null>(null);
  const presenceRevision = useRef(0);
  const [sosAlerts, setSosAlerts] = useState<SosAlert[]>([]);
  const [stats, setStats] = useState<StatsResponse | null>(null);
  const [outbox, setOutbox] = useState<OutboxEntry[]>([]);
  const [browserOnline, setBrowserOnline] = useState(
    typeof navigator === "undefined" ? true : navigator.onLine,
  );

  const socketRef = useRef<Socket | null>(null);
  const syncRef = useRef<SyncClient | null>(null);
  const outboxRef = useRef<OutboxEngine | null>(null);
  const ackRef = useRef<AckEngine | null>(null);
  const identityRef = useRef<DeviceIdentity | null>(null);
  const apiToken = () => identityRef.current?.hostedIdentityRejected ? "" : identityRef.current?.token ?? "";

  const pushMessages = useCallback((incoming: Message[]) => {
    setMessages((prev) => {
      const next = new Map(prev);
      for (const message of incoming) {
        const list = next.get(message.streamId) ?? [];
        const prior = list.find((m) => m.id === message.id);
        next.set(message.streamId, [...list.filter((m) => m.id !== message.id), mergeDeliveryState(prior, message)]);
      }
      for (const [streamId, list] of next) {
        next.set(
          streamId,
          [...list].sort(
            (a, b) => (a.sequenceNumber ?? 0) - (b.sequenceNumber ?? 0),
          ),
        );
      }
      return next;
    });
  }, []);

  const refreshOutboxList = useCallback(async (db: Awaited<ReturnType<typeof openDeadnetDb>>) => {
    if (outboxRef.current) {
      setOutbox(await outboxRef.current.list());
    }
    void db;
  }, []);

  const refreshDevices = useCallback(async () => {
    const token = apiToken();
    if (!token || !identityRef.current) return;
    const revision = presenceRevision.current;
    try {
      const result = await api.devices(backendUrl, token);
      if (backendRef.current !== backendUrl || presenceRevision.current !== revision) return;
      setPresenceStatus("ready"); setPresenceError(null);
      setDevices(result.devices);
      await (await openDeadnetDb(backendUrl)).put("meta", result.devices, "devices");
    } catch (err) {
      if (backendRef.current === backendUrl && presenceRevision.current === revision) {
        setPresenceStatus("error");
        setPresenceError((err as Error).message || "Could not refresh authenticated presence.");
      }
    }
  }, [backendUrl]);

  const refreshChannels = useCallback(async () => {
    const token = apiToken();
    if (!token) return;
    try {
      const result = await api.channels(backendUrl, token);
      if (backendRef.current !== backendUrl) return;
      setChannels(result.channels);
      await (await openDeadnetDb(backendUrl)).put("meta", result.channels, "channels");
    } catch {
      /* offline */
    }
  }, [backendUrl]);

  const refreshStats = useCallback(async () => {
    const token = apiToken();
    if (!token) return;
    try {
      const result = await api.stats(backendUrl, token);
      if (backendRef.current === backendUrl) setStats(result);
    } catch {
      /* offline */
    }
  }, [backendUrl]);

  /* Main connection lifecycle for the current backend + identity. */
  const startSession = useCallback(async (db: Awaited<ReturnType<typeof openDeadnetDb>>, device: DeviceIdentity) => {
    setPhase("connecting");
    const socket = connectSocket(backendUrl, device.token, device.deviceId);
    socketRef.current = socket;

    const outboxEngine = new OutboxEngine(db, {
      onQueued: () => refreshOutboxList(db),
      onSent: async (entry, sequence, serverTimestamp, counts) => {
        if (!sessionSent.current.has(entry.id)) {
          sessionSent.current.add(entry.id);
          setSessionMessages(sessionSent.current.size);
        }
        // Reflect durable persistence in the visible history.
        const sent: Message = {
            id: entry.id,
            streamId: entry.streamId,
            kind: entry.kind,
            senderId: device.deviceId,
            senderUsername: device.username,
            content: entry.content,
            status: "sent",
            ...counts,
            sequenceNumber: sequence,
            clientTimestamp: entry.clientTimestamp,
            serverTimestamp,
            severity: entry.severity as Message["severity"],
          };
        pushMessages([sent]);
        if (entry.kind === "sos") await addSosAlert({ ...sent, severity: sent.severity as SosAlert["severity"], sequenceNumber: sequence, serverTimestamp, manualSeverity: sent.severity as SosAlert["severity"], classification: { severity: "unknown", category: "unknown", source: "none", requiresHumanReview: true, manualOverride: true }, acknowledged: false, acknowledgedCount: 0, humanAcknowledgedByMe: false }, db);
        await refreshOutboxList(db);
      },
      onFailed: (_entry, reason) => { setError(reason); void refreshOutboxList(db); },
    });
    outboxRef.current = outboxEngine;
    await outboxEngine.initializeQueueOrder();
    if (socketRef.current !== socket) return;
    setOutbox(await outboxEngine.list());

    const ackEngine = new AckEngine(db);
    ackRef.current = ackEngine;

    const receive = async (incoming: Message[]) => {
      if (socketRef.current !== socket) return;
      pushMessages(incoming);
      for (const message of incoming) if (message.kind === "sos") {
        await addSosAlert({
          ...message, severity: message.severity as SosAlert["severity"],
          sequenceNumber: message.sequenceNumber!, serverTimestamp: message.serverTimestamp!,
          classification: { severity: "unknown", category: "unknown", source: "none", requiresHumanReview: true, manualOverride: true },
          manualSeverity: message.severity as SosAlert["severity"],
          acknowledged: false, acknowledgedCount: 0, humanAcknowledgedByMe: false,
        }, db);
      }
      await ackEngine.flush(socket);
      void refreshStats();
    };
    const sync = new SyncClient(db, socket, device.deviceId, receive);
    syncRef.current = sync;
    const recover = async () => {
      if (socketRef.current !== socket) return;
      try {
        await ackEngine.flush(socket);
        await sync.synchronize();
        await outboxEngine.flush(socket, device.deviceId);
        for (const pending of await db.getAll("sos_acknowledgements")) {
          if (pending.confirmed !== false) continue;
          const result = await emitWithAck<{ ok?: boolean }>(socket, "sos:acknowledge", { broadcastId: pending.broadcastId });
          if (result.ok) {
            await db.put("sos_acknowledgements", { ...pending, confirmed: true });
            const alert = await db.get("sos_broadcasts", pending.broadcastId);
            if (alert) await db.put("sos_broadcasts", { ...alert, humanAcknowledgedByMe: true });
            setSosAlerts((previous) => previous.map((alert) => alert.id === pending.broadcastId ? { ...alert, humanAcknowledgedByMe: true, acknowledged: true } : alert));
          }
        }
        await Promise.all([refreshChannels(), refreshDevices(), refreshStats()]);
      } catch (err) { setError((err as Error).message); }
    };
    socket.on("hello", () => {
      device.authFailures = 0;
      device.hostedIdentityRejected = false;
      void db.put("identity", device, "device");
      setIdentity({ ...device });
      setPhase("connected");
      presenceRevision.current += 1;
      setPresenceStatus("loading");
      setError(null);
      void recover();
    });
    const onLive = (message: Message) => {
      if (sync.isSyncing()) sync.bufferLive(message.streamId, message);
      else void persistMessages(db, [message], device.deviceId).then(receive).catch((err: Error) => setError(err.message));
    };
    socket.on("message:new", onLive);
    socket.on("message:status", (status: MessageStatusEvent) => {
      void (async () => {
        const previous = await db.get("messages", status.id);
        if (previous) await db.put("messages", mergeDeliveryState(previous, { ...previous, status: "delivered", deliveredCount: status.deliveredCount, recipientCount: status.recipientCount }));
      })();
      setMessages((prev) => {
        const next = new Map(prev);
        const list = next.get(status.streamId) ?? [];
        next.set(
          status.streamId,
          list.map((m) =>
            m.id === status.id
              ? mergeDeliveryState(m, { ...m, status: "delivered", deliveredCount: status.deliveredCount, recipientCount: status.recipientCount })
              : m,
          ),
        );
        return next;
      });
    });

    socket.on("sos:new", (broadcast: SosNewEvent) => {
      onLive({ ...broadcast, streamId: SOS_GLOBAL_STREAM, kind: "sos", status: "sent" });
    });

    socket.on("sos:acknowledged", (event: SosAcknowledgedEvent) => {
      void (async () => {
        const previous = await db.get("sos_broadcasts", event.broadcastId);
        if (previous) await db.put("sos_broadcasts", { ...previous, acknowledgedCount: event.acknowledgedCount,
          humanAcknowledgedByMe: event.acknowledgedBy === device.deviceId || (previous as SosAlert).humanAcknowledgedByMe });
      })();
      setSosAlerts((prev) =>
        prev.map((a) =>
          a.id === event.broadcastId
            ? {
                ...a,
                acknowledged: true,
                acknowledgedCount: event.acknowledgedCount,
                humanAcknowledgedByMe:
                  a.humanAcknowledgedByMe ||
                  event.acknowledgedBy === identityRef.current?.deviceId,
              }
            : a,
        ),
      );
    });

    socket.on("device:connected", (event: PresenceEvent) => {
      if (socketRef.current !== socket) return;
      presenceRevision.current += 1;
      setDevices((previous) => applyPresenceEvent(previous, event, true));
      void refreshDevices();
      void refreshStats();
    });
    socket.on("device:disconnected", (event: PresenceEvent) => {
      if (socketRef.current !== socket) return;
      presenceRevision.current += 1;
      setDevices((previous) => applyPresenceEvent(previous, event, false));
      void refreshDevices();
      void refreshStats();
    });
    socket.on("channel:created", () => {
      void refreshChannels();
    });

    socket.on("connect_error", (err: Error & { data?: { hostedIdentityRejected?: boolean } }) => {
      if (socketRef.current !== socket) return;
      if (err.message === "AUTH_INVALID") {
        const current = identityRef.current ?? device;
        const failures = (current.authFailures ?? 0) + 1;
        current.authFailures = failures;
        current.hostedIdentityRejected = err.data?.hostedIdentityRejected === true;
        setIdentity({ ...current });
        void db.put("identity", current, "device");
        if (current.hostedIdentityRejected || failures >= AUTH_FAILURE_LIMIT) {
          socket.disconnect();
          setPhase("auth-failed");
        } else {
          setPhase("server-unreachable");
          setTimeout(() => { if (socketRef.current === socket && !identityRef.current?.hostedIdentityRejected) socket.connect(); }, 1000);
        }
      } else {
        setPhase("server-unreachable");
      }
    });

    socket.on("disconnect", () => {
      setPhase(identityRef.current?.hostedIdentityRejected ? "auth-failed" : "server-unreachable");
    });

    socket.on("ratelimit:rejected", ({ reason }: { reason: string }) => setError(`Rate limit reached: ${reason}. Messages remain in the local queue.`));
    socket.connect();
    // Retry recoverable failures while the authenticated connection remains available.
    const retry = setInterval(() => { if (socket.connected) void recover(); }, 5000);
    socket.on("disconnect", () => { if (socketRef.current !== socket) clearInterval(retry); });
    socket.on("deadnet:dispose", () => clearInterval(retry));

  }, [backendUrl, pushMessages, refreshChannels, refreshDevices, refreshStats, refreshOutboxList]);

  const addSosAlert = useCallback(async (alert: SosAlert, db: Awaited<ReturnType<typeof openDeadnetDb>>) => {
    const existing = await db.get("sos_broadcasts", alert.id);
    const humanAck = await db.get("sos_acknowledgements", alert.id);
    const saved = { ...alert, ...existing, humanAcknowledgedByMe: Boolean(humanAck && humanAck.confirmed !== false) || (existing as SosAlert | undefined)?.humanAcknowledgedByMe || false } as SosAlert;
    await db.put("sos_broadcasts", saved);
    if (backendRef.current !== backendUrl) return;
    setSosAlerts((prev) => [...prev.filter((a) => a.id !== saved.id), saved].sort((a, b) => a.sequenceNumber - b.sequenceNumber));
  }, [backendUrl]);

  /* Boot: load or register the identity for this backend. */
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const db = await openDeadnetDb(backendUrl);
      const stored = await db.get("identity", "device");
      if (cancelled) return;
      if (stored) {
        identityRef.current = stored;
        setIdentity(stored);
        // Restore visible history from IndexedDB (offline readable).
        const all: Message[] = await db.getAll("messages");
        const byStream = new Map<StreamId, Message[]>();
        for (const message of all) {
          const list = byStream.get(message.streamId) ?? [];
          if (!list.some((m) => m.id === message.id)) list.push(message);
          byStream.set(message.streamId, list);
        }
        for (const [streamId, list] of byStream) {
          byStream.set(streamId, [...list].sort((a, b) => (a.sequenceNumber ?? 0) - (b.sequenceNumber ?? 0)));
        }
        if (cancelled) return;
        setChannels((await db.get("meta", "channels") as ChannelSummary[] | undefined) ?? []);
        setDevices((await db.get("meta", "devices") as DeviceSummary[] | undefined) ?? []);
        setMessages(byStream);
        // Restore persisted SOS broadcasts.
        const storedSos = (await db.getAll("sos_broadcasts")) as SosAlert[];
        setSosAlerts(storedSos.sort((a, b) => a.sequenceNumber - b.sequenceNumber));
        if (cancelled) return;
        if (stored.hostedIdentityRejected) {
          setOutbox(await db.getAll("outbox"));
          setPhase("auth-failed");
        } else await startSession(db, stored);
      } else {
        setPhase("registering");
      }
    })().catch((err: Error) => { if (!cancelled) { setError(`Local storage unavailable: ${err.message}`); setPhase("registering"); } });
    return () => {
      cancelled = true;
      socketRef.current?.listeners("deadnet:dispose").forEach((fn) => fn());
      socketRef.current?.removeAllListeners();
      socketRef.current?.disconnect();
      socketRef.current = null;
    };
  }, [backendUrl]);

  useEffect(() => {
    let active = true;
    const probe = async () => {
      try {
        const response = await fetch(`${backendUrl}/api/health`, { signal: AbortSignal.timeout(3000) });
        if (active) setServerReachable(response.ok);
      } catch { if (active) setServerReachable(false); }
    };
    void probe();
    const timer = setInterval(() => { void probe(); void refreshStats(); }, 1000);
    return () => { active = false; clearInterval(timer); };
  }, [backendUrl, refreshStats]);

  /* Browser network status: informational only. */
  useEffect(() => {
    const goOnline = () => setBrowserOnline(true);
    const goOffline = () => setBrowserOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);

  const register = useCallback(async (username: string, registrationCode?: string) => {
    const result = await api.register(backendUrl, username, registrationCode);
    const device: DeviceIdentity = {
      deviceId: result.deviceId,
      username: result.username,
      token: result.token,
      registeredAt: new Date().toISOString(),
      authFailures: 0,
    };
    const db = await openDeadnetDb(backendUrl);
    await db.put("identity", device, "device");
    identityRef.current = device;
    setIdentity(device);
    setPhase("connecting");
    await startSession(db, device);
  }, [backendUrl, startSession]);

  const resetIdentity = useCallback(async () => {
    socketRef.current?.listeners("deadnet:dispose").forEach((fn) => fn());
    socketRef.current?.removeAllListeners();
    socketRef.current?.disconnect();
    socketRef.current = null;
    outboxRef.current = null;
    syncRef.current = null;
    ackRef.current = null;
    identityRef.current = null;
    setIdentity(null);
    setMessages(new Map());
    setSosAlerts([]);
    setOutbox([]);
    setChannels([]);
    setDevices([]); setStats(null); setError(null);
    setPresenceStatus("loading"); setPresenceError(null); presenceRevision.current += 1;
    await clearInstanceData(backendUrl);
    setPhase("registering");
  }, [backendUrl]);

  const setBackendUrl = useCallback(async (url: string) => {
    url = new URL(url).origin;
    if (url === backendUrl) return;
    socketRef.current?.listeners("deadnet:dispose").forEach((fn) => fn());
    socketRef.current?.removeAllListeners();
    socketRef.current?.disconnect();
    socketRef.current = null;
    outboxRef.current = null;
    syncRef.current = null;
    ackRef.current = null;
    url = new URL(url).origin;
    saveBackendUrl(url);
    backendRef.current = url;
    setBackendUrlState(url);
    // The boot effect for the new origin takes over (instance-scoped identity).
    setPhase("booting");
    setIdentity(null);
    identityRef.current = null;
    setMessages(new Map());
    setSosAlerts([]);
    setOutbox([]); setChannels([]); setDevices([]); setStats(null); setError(null);
    setPresenceStatus("loading"); setPresenceError(null); presenceRevision.current += 1;
    sessionSent.current.clear(); setSessionMessages(0);
  }, [backendUrl]);

  const composeMessage = useCallback(
    async (streamId: StreamId, kind: "channel" | "dm", content: string) => {
      const engine = outboxRef.current;
      const db = await openDeadnetDb(backendUrl);
      const target = engine ?? new OutboxEngine(db, {
        onQueued: () => refreshOutboxList(db),
        onSent: () => refreshOutboxList(db),
        onFailed: () => refreshOutboxList(db),
      });
      const entry = await target.compose({ streamId, kind, content, severity: "info" });
      // Immediate flush attempt when connected (entry is already durable).
      if (socketRef.current?.connected && identityRef.current) {
        await target.flush(socketRef.current, identityRef.current.deviceId);
      }
      setOutbox(await target.list());
      void entry;
    },
    [backendUrl, refreshOutboxList],
  );

  const composeSos = useCallback(
    async (content: string, severity: "info" | "warning" | "critical" | "life-threatening") => {
      const db = await openDeadnetDb(backendUrl);
      const engine = outboxRef.current ?? new OutboxEngine(db, {
        onQueued: () => refreshOutboxList(db),
        onSent: () => refreshOutboxList(db),
        onFailed: () => refreshOutboxList(db),
      });
      await engine.compose({
        streamId: SOS_GLOBAL_STREAM,
        kind: "sos",
        content,
        severity,
        sos: { manualSeverity: severity, manualOverride: true },
      });
      if (socketRef.current?.connected && identityRef.current) {
        await engine.flush(socketRef.current, identityRef.current.deviceId);
      }
      setOutbox(await engine.list());
    },
    [backendUrl, refreshOutboxList],
  );

  const retryOutboxEntry = useCallback(async (id: string) => {
    const engine = outboxRef.current;
    if (!engine) return;
    await engine.retry(id);
    setOutbox(await engine.list());
    if (socketRef.current?.connected && identityRef.current) {
      await engine.flush(socketRef.current, identityRef.current.deviceId);
    }
  }, []);

  const removeOutboxEntry = useCallback(async (id: string) => {
    const engine = outboxRef.current;
    if (!engine) return;
    await engine.remove(id);
    setOutbox(await engine.list());
  }, []);

  const acknowledgeSos = useCallback(async (broadcastId: string) => {
    const socket = socketRef.current;
    if (!socket?.connected) return;
    const db = await openDeadnetDb(backendUrl);
    await db.put("sos_acknowledgements", {
      broadcastId,
      acknowledgedAt: new Date().toISOString(),
      confirmed: false,
    });
    let result: { ok?: boolean; error?: { message: string } };
    try { result = await emitWithAck(socket, "sos:acknowledge", { broadcastId }); }
    catch { setError("Human acknowledgement is pending server confirmation; it will retry after reconnection."); return; }
    if (!result.ok) { setError(result.error?.message ?? "SOS acknowledgement failed"); return; }
    const pending = await db.get("sos_acknowledgements", broadcastId);
    if (pending) await db.put("sos_acknowledgements", { ...pending, confirmed: true });
    const alert = await db.get("sos_broadcasts", broadcastId);
    if (alert) await db.put("sos_broadcasts", { ...alert, humanAcknowledgedByMe: true } as SosAlert);
    setSosAlerts((prev) =>
      prev.map((a) =>
        a.id === broadcastId ? { ...a, humanAcknowledgedByMe: true, acknowledged: true } : a,
      ),
    );
  }, [backendUrl]);

  const joinChannel = useCallback(async (channelId: string) => {
    const token = apiToken();
    if (!token) return;
    await api.joinChannel(backendUrl, token, channelId);
    // Backend updates every authenticated tab's stream rooms atomically with membership.
    await refreshChannels();
  }, [backendUrl, refreshChannels]);

  const leaveChannel = useCallback(async (channelId: string) => {
    const token = apiToken();
    if (!token) return;
    await api.leaveChannel(backendUrl, token, channelId);
    await refreshChannels();
  }, [backendUrl, refreshChannels]);

  const createChannel = useCallback(async (name: string, description: string) => {
    const token = apiToken();
    if (!token) return;
    await api.createChannel(backendUrl, token, name, description);
    await refreshChannels();
  }, [backendUrl, refreshChannels]);

  const changeUsername = useCallback(async (username: string) => {
    const token = apiToken();
    if (!token || !identityRef.current) return;
    await api.changeUsername(backendUrl, token, username);
    const updated = { ...identityRef.current, username };
    identityRef.current = updated;
    setIdentity(updated);
    const db = await openDeadnetDb(backendUrl);
    await db.put("identity", updated, "device");
  }, [backendUrl]);

  const store = useMemo<AppStore>(() => ({
    phase, error, serverReachable, sessionMessages,
    backendUrl,
    identity,
    messages,
    channels,
    devices, presenceStatus, presenceError,
    sosAlerts,
    stats,
    outbox,
    username: identity?.username ?? "",
    browserOnline,
    setBackendUrl,
    register,
    resetIdentity,
    composeMessage,
    composeSos,
    retryOutboxEntry,
    removeOutboxEntry,
    acknowledgeSos,
    refreshDevices,
    refreshChannels,
    refreshStats,
    joinChannel, leaveChannel,
    createChannel,
    changeUsername,
  }), [phase, error, serverReachable, sessionMessages, backendUrl, identity, messages, channels, devices, presenceStatus, presenceError, sosAlerts, stats, outbox, browserOnline]);

  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>;
}

export function useApp(): AppStore {
  const store = useContext(StoreContext);
  if (!store) throw new Error("useApp requires AppProvider");
  return store;
}

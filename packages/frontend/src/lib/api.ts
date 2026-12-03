/**
 * REST client for the DEADNET backend (Phase 3 contracts).
 */
import type { Message } from "@deadnet/shared";

export class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public status: number,
    public retryAfterMs?: number,
  ) {
    super(message);
  }
}

async function request<T>(
  baseUrl: string,
  path: string,
  options: RequestInit & { token?: string } = {},
): Promise<T> {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    ...(options.headers as Record<string, string> | undefined),
  };
  if (options.token) {
    headers.authorization = `Bearer ${options.token}`;
  }
  const res = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers,
    body: options.body,
  });
  if (res.status === 204) return undefined as T;
  const body = (await res.json().catch(() => ({}))) as
    | T
    | { error?: { code: string; message: string; details?: { retryAfterMs?: number } } };
  if (!res.ok) {
    const err = (body as { error?: { code: string; message: string; details?: { retryAfterMs?: number } } }).error;
    throw new ApiError(
      err?.code ?? "INTERNAL_ERROR",
      err?.message ?? `request failed (${res.status})`,
      res.status,
      err?.details?.retryAfterMs,
    );
  }
  return body as T;
}

export interface RegisterResponse {
  deviceId: string;
  username: string;
  token: string;
}

export interface ChannelSummary {
  channelId: string;
  name: string;
  description: string;
  isDefault: boolean;
  memberCount: number;
  joined: boolean;
}

export interface DeviceSummary {
  deviceId: string;
  username: string;
  connected: boolean;
}

export interface HistoryResponse {
  streamId: string;
  watermark: number;
  hasMore: boolean;
  messages: Message[];
}

export interface StatsResponse {
  devices: number;
  connectedDevices: number;
  channels: number;
  messages: number;
  sosBroadcasts: number;
  unacknowledgedCriticalSos: number;
  deploymentMode: string;
  storageMode?: "persistent" | "ephemeral";
  localServer: { host: string; port: number; protocol: string };
  uptimeSeconds: number;
}

export interface SosListItem {
  id: string;
  senderId: string;
  content: string;
  severity: string;
  manualSeverity: string | null;
  sequenceNumber: number;
  serverTimestamp: string;
  clientTimestamp: string;
}

export const api = {
  register: (baseUrl: string, username: string, registrationCode?: string) =>
    request<RegisterResponse>(baseUrl, "/api/register", {
      method: "POST",
      body: JSON.stringify({ username, ...(registrationCode ? { registrationCode } : {}) }),
    }),

  changeUsername: (baseUrl: string, token: string, username: string) =>
    request<{ ok: boolean; username: string }>(baseUrl, "/api/username", {
      method: "POST",
      token,
      body: JSON.stringify({ username }),
    }),

  channels: (baseUrl: string, token: string) =>
    request<{ channels: ChannelSummary[] }>(baseUrl, "/api/channels", { token }),

  createChannel: (baseUrl: string, token: string, name: string, description = "") =>
    request<{ channelId: string; name: string }>(baseUrl, "/api/channels", {
      method: "POST",
      token,
      body: JSON.stringify({ name, description }),
    }),

  joinChannel: (baseUrl: string, token: string, channelId: string) =>
    request<{ ok: boolean }>(baseUrl, `/api/channels/${channelId}/join`, {
      method: "POST",
      token,
    }),

  leaveChannel: (baseUrl: string, token: string, channelId: string) =>
    request<{ ok: boolean }>(baseUrl, `/api/channels/${channelId}/leave`, { method: "POST", token }),

  channelHistory: (
    baseUrl: string,
    token: string,
    channelId: string,
    after = 0,
    limit = 100,
  ) =>
    request<HistoryResponse>(
      baseUrl,
      `/api/channels/${channelId}/history?after=${after}&limit=${limit}`,
      { token },
    ),

  dmHistory: (baseUrl: string, token: string, otherDeviceId: string, after = 0) =>
    request<HistoryResponse>(
      baseUrl,
      `/api/dms/${otherDeviceId}/history?after=${after}`,
      { token },
    ),

  devices: (baseUrl: string, token: string) =>
    request<{ devices: DeviceSummary[] }>(baseUrl, "/api/devices", { token }),

  sos: (baseUrl: string, token: string) =>
    request<{ broadcasts: SosListItem[] }>(baseUrl, "/api/sos", { token }),

  stats: (baseUrl: string, token: string) =>
    request<StatsResponse>(baseUrl, "/api/stats", { token }),
};

/**
 * Backend instance configuration.
 * The default is the current origin (dev proxy or the single-origin
 * production server). Changing the address switches the instance scope:
 * identity, message history and outbox are keyed per backend origin.
 */

export interface FrontendConfig {
  backendUrl: string;
}

const BACKEND_KEY = "deadnet.backendUrl";

export function defaultBackendUrl(): string {
  if (typeof window === "undefined") return "http://127.0.0.1:4000";
  return window.location.origin;
}

export function loadBackendUrl(): string {
  if (typeof localStorage === "undefined") return defaultBackendUrl();
  const stored = localStorage.getItem(BACKEND_KEY);
  if (stored && /^https?:\/\//.test(stored)) return stored;
  return defaultBackendUrl();
}

/** The backend address itself is UI configuration (not a secret). */
export function saveBackendUrl(url: string): void {
  if (typeof localStorage !== "undefined") {
    localStorage.setItem(BACKEND_KEY, url);
  }
}

/** Stable, filesystem-safe scope key for a backend origin. */
export function originScope(origin: string): string {
  return encodeURIComponent(new URL(origin).origin);
}

export const APP_VERSION = "0.1.0-phase4";

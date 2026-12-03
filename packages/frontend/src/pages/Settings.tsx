/**
 * Settings (Requirements 12.1-12.4).
 */
import { useState } from "react";
import { useApp } from "../state/store.js";
import { api } from "../lib/api.js";
import { APP_VERSION } from "../lib/config.js";
import {
  Button,
  Card,
  Field,
  Modal,
  StatusDot,
  TextInput,
} from "../components/ui.js";
import { validateUsername } from "./Register.js";

export function Settings() {
  const {
    identity,
    username,
    backendUrl,
    stats,
    phase,
    changeUsername,
    setBackendUrl,
    resetIdentity,
    outbox,
  } = useApp();

  const [nameDraft, setNameDraft] = useState(username);
  const [nameError, setNameError] = useState<string | null>(null);
  const [nameBusy, setNameBusy] = useState(false);
  const [urlDraft, setUrlDraft] = useState(backendUrl);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [resetOpen, setResetOpen] = useState(false);

  async function onSaveName(event: React.FormEvent) {
    event.preventDefault();
    const error = validateUsername(nameDraft);
    if (error) {
      setNameError(error);
      return;
    }
    setNameError(null);
    setNameBusy(true);
    try {
      await changeUsername(nameDraft.trim());
    } catch (err) {
      setNameError((err as Error).message);
    } finally {
      setNameBusy(false);
    }
  }

  async function onApplyUrl() {
    let url = urlDraft.trim();
    if (!/^https?:\/\//.test(url)) {
      url = `http://${url}`;
    }
    try {
      const parsed = new URL(url);
      if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password) throw new Error("Invalid backend URL");
      url = parsed.origin;
    } catch {
      setUrlError("Enter a valid backend address, e.g. http://192.168.1.20:4000");
      return;
    }
    setUrlError(null);
    // Switching the backend switches to the instance-scoped identity and
    // history stored for that origin.
    await setBackendUrl(url);
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="font-mono text-xl font-bold tracking-widest text-slate-100">
          SETTINGS
        </h1>
      </div>

      <Card title="Identity">
        <dl className="mb-4 space-y-2 text-sm">
          <div className="flex justify-between gap-2">
            <dt className="text-slate-400">Callsign</dt>
            <dd className="font-mono text-slate-200">{username || "—"}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-slate-400">Device identifier</dt>
            <dd className="font-mono text-xs text-slate-300">
              {identity ? `dev…${identity.deviceId.slice(-6)}` : "—"}
            </dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-slate-400">Registered</dt>
            <dd className="font-mono text-xs text-slate-300">
              {identity ? new Date(identity.registeredAt).toLocaleString() : "—"}
            </dd>
          </div>
        </dl>
        <form onSubmit={onSaveName} className="flex items-end gap-2">
          <div className="flex-1">
            <Field label="Change callsign" error={nameError}>
              <TextInput
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                maxLength={32}
              />
            </Field>
          </div>
          <Button type="submit" loading={nameBusy}>
            Save
          </Button>
        </form>
      </Card>

      <Card title="Backend instance">
        <p className="mb-3 text-xs text-slate-500">
          Identity, message history and queued messages are scoped per backend
          address. Changing it switches to the local data stored for that
          server; your messages on the other server remain under its address.
        </p>
        <div className="flex items-end gap-2">
          <div className="flex-1">
            <Field label="Backend address" error={urlError}>
              <TextInput
                value={urlDraft}
                onChange={(e) => setUrlDraft(e.target.value)}
                placeholder="http://192.168.1.20:4000"
              />
            </Field>
          </div>
          <Button variant="ghost" onClick={() => void onApplyUrl()}>
            Apply
          </Button>
        </div>
      </Card>

      <Card title="Server">
        <ul className="space-y-2 text-sm">
          <li className="flex items-center justify-between">
            <span className="text-slate-400">Connectivity</span>
            <StatusDot
              tone={phase === "connected" ? "connected" : "emergency"}
              label={phase === "connected" ? "Connected" : "Disconnected"}
            />
          </li>
          <li className="flex items-center justify-between">
            <span className="text-slate-400">Deployment mode</span>
            <span className="font-mono text-xs text-slate-300">
              {stats?.deploymentMode ?? "—"}
            </span>
          </li>
          <li className="flex items-center justify-between">
            <span className="text-slate-400">Server uptime</span>
            <span className="font-mono text-xs text-slate-300">
              {stats ? `${stats.uptimeSeconds}s` : "—"}
            </span>
          </li>
        </ul>
      </Card>

      {phase === "auth-failed" && outbox.length > 0 && <Card title="Drafts from the previous identity"><p className="mb-3 text-sm text-slate-400">Copy any drafts you want to keep before resetting. They cannot be sent using the rejected identity.</p>{outbox.map(entry => <p key={entry.id} className="mb-2 whitespace-pre-wrap break-words text-sm text-slate-300">{entry.content}</p>)}</Card>}

      <Card title="Identity reset">
        <p className="mb-3 text-xs text-slate-500">
          Clears the device identity, local message history and queued messages
          for this backend. You will need to register again. This cannot be
          undone.
        </p>
        <Button variant="danger" onClick={() => setResetOpen(true)}>
          Reset identity and local data
        </Button>
      </Card>

      <Card title="About">
        <ul className="space-y-2 text-xs text-slate-500">
          <li>DEADNET v{APP_VERSION} — MIT licensed.</li>
          <li>
            <strong className="text-slate-400">Trusted-LAN model:</strong> in
            LAN mode traffic travels over plain HTTP within your local
            network. There is no end-to-end encryption; anyone on the same
            network segment with sufficient access could observe traffic. Use
            hosted mode (HTTPS) for public demonstrations.
          </li>
          <li>
            Internet availability is never assumed or verified by this
            application; all core features work against the local server only.
          </li>
        </ul>
      </Card>

      <Modal open={resetOpen} title="Confirm identity reset" onClose={() => setResetOpen(false)}>
        <p className="text-sm text-slate-300">
          This permanently clears your local identity, message history and
          queued messages for{" "}
          <span className="font-mono text-xs">{backendUrl}</span>. Continue?
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setResetOpen(false)}>
            Cancel
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              setResetOpen(false);
              void resetIdentity();
            }}
          >
            Reset everything
          </Button>
        </div>
      </Modal>
    </div>
  );
}

/** Convenience export for tests: reachability probe. */
export async function probeServer(url: string, token: string) {
  try {
    await api.stats(url, token);
    return true;
  } catch {
    return false;
  }
}

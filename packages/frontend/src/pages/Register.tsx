/**
 * Initial registration screen (Requirements 2.1-2.4, 2.10, 2.13).
 */
import { useEffect, useState } from "react";
import { Radiation } from "lucide-react";
import { useApp } from "../state/store.js";
import { Button, ErrorState, Field, PrototypeLabel, TextInput } from "../components/ui.js";

export function validateUsername(name: string): string | null {
  if (name.trim().length === 0) return "Username is required.";
  if (name.length > 32) return "Username must be at most 32 characters.";
  if (!/^[A-Za-z0-9_.\- ]+$/.test(name)) {
    return "Username may contain letters, digits, spaces, dot, underscore and hyphen only.";
  }
  return null;
}

export function RegisterScreen() {
  const { register, phase, resetIdentity, identity, backendUrl } = useApp();
  const [registrationCode, setRegistrationCode] = useState("");
  const [configuration, setConfiguration] = useState<{ deploymentMode?: string; registrationMode?: string; storageMode?: string }>({});
  useEffect(() => {
    let active = true;
    void fetch(`${backendUrl}/api/health`).then(r => r.json()).then(value => { if (active) setConfiguration(value); }).catch(() => {});
    return () => { active = false; };
  }, [backendUrl]);
  const [username, setUsername] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const authFailed = phase === "auth-failed";
  const failureCount = identity?.authFailures ?? 0;

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    const validationError = validateUsername(username);
    if (validationError) {
      setError(validationError);
      return;
    }
    setError(null);
    setBusy(true);
    try {
      if (registrationCode) await register(username.trim(), registrationCode);
      else await register(username.trim());
      setRegistrationCode("");
    } catch (err) {
      setError((err as Error).message || "Registration failed. Check the server address in Settings.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-base p-4">
      <div className="w-full max-w-md rounded-md border border-slate-800 bg-surface p-6">
        <div className="mb-6 flex items-center gap-3">
          <Radiation aria-hidden className="h-10 w-10 text-primary" />
          <div>
            <h1 className="font-mono text-2xl font-bold tracking-widest text-slate-100">
              DEADNET
            </h1>
            <p className="text-xs text-slate-500">
              When the world goes offline, humanity stays connected.
            </p>
          </div>
        </div>

        {configuration.deploymentMode === "hosted" && <p role="note" className="mb-4 rounded border border-primary/40 p-3 text-sm text-slate-300">Public demonstration — internet required. LAN mode is the intended internet-independent deployment. Use fictional names and messages only; do not enter confidential or real emergency information.{configuration.storageMode !== "persistent" && <span className="mt-2 block text-primary">Temporary hosted demo: identities, messages and server history may reset when the instance restarts or sleeps.</span>}</p>}
        {configuration.registrationMode === "closed" && <p role="status" className="mb-3 text-primary">New registrations are closed. Contact the demonstration operator.</p>}
        {authFailed ? (
          <div className="space-y-4">
            <ErrorState
              message={`${identity?.hostedIdentityRejected ? "The hosted server no longer accepts this device identity. Temporary demo storage may have reset. Automatic authentication retries have stopped." : `Authentication failed ${failureCount} times. Your stored device identity is no longer accepted by this server (it may have been reset).`} ${configuration.registrationMode === "invite" || identity?.hostedIdentityRejected ? "Re-register using your invitation." : "Register again with a new identity."} Resetting clears this server's local history and queued drafts; copy any important drafts from Settings before continuing.`}
            />
            <Button
              variant="danger"
              className="w-full"
              onClick={() => void resetIdentity()}
            >
              Reset identity and re-register
            </Button>
          </div>
        ) : (
          <form onSubmit={onSubmit} noValidate className="space-y-4">
            <Field
              label="Callsign / username"
              hint="1–32 characters. Your device registers with this server and receives a secure device token."
              error={error}
            >
              <TextInput
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="e.g. survivor-01"
                autoFocus
                aria-label="Username"
                autoComplete="off"
              />
            </Field>
            {configuration.registrationMode === "invite" && <Field label="Demonstration access code" hint="Use the invitation supplied privately by the project owner."><TextInput type="password" autoComplete="off" value={registrationCode} onChange={event => setRegistrationCode(event.target.value)} /></Field>}
            <Button type="submit" disabled={busy || configuration.registrationMode === "closed"} loading={busy} className="w-full">
              Connect to network
            </Button>
          </form>
        )}

        <div className="mt-6 border-t border-slate-800 pt-4">
          <PrototypeLabel />
        </div>
      </div>
    </main>
  );
}

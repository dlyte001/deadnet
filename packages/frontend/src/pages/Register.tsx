/**
 * Initial registration screen (Requirements 2.1-2.4, 2.10, 2.13).
 */
import { useState } from "react";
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
  const { register, phase, resetIdentity, identity } = useApp();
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
      await register(username.trim());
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

        {authFailed ? (
          <div className="space-y-4">
            <ErrorState
              message={`Authentication failed ${failureCount} times. Your stored device identity is no longer accepted by this server (it may have been reset). Start fresh with a new identity; local history for this server will be cleared.`}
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
            <Button type="submit" loading={busy} className="w-full">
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

/**
 * DEADNET design system primitives (Requirements 13.x).
 * Dark emergency command-centre, restrained visuals, safe text rendering.
 */
import { AlertTriangle, Inbox, Loader2, ShieldAlert } from "lucide-react";
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from "react";

export function Card({
  title,
  children,
  className = "",
  actions,
}: {
  title?: ReactNode;
  children: ReactNode;
  className?: string;
  actions?: ReactNode;
}) {
  return (
    <section
      className={`rounded-md border border-slate-800 bg-surface p-4 ${className}`}
    >
      {(title || actions) && (
        <header className="mb-3 flex items-center justify-between gap-2">
          {title && (
            <h2 className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-400">
              {title}
            </h2>
          )}
          {actions}
        </header>
      )}
      {children}
    </section>
  );
}

type ButtonVariant = "primary" | "danger" | "ghost" | "connected";

export function Button({
  variant = "primary",
  loading = false,
  children,
  className = "",
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  loading?: boolean;
}) {
  const styles: Record<ButtonVariant, string> = {
    primary: "bg-primary text-[#0B0F14] hover:brightness-110 disabled:opacity-50",
    danger: "bg-emergency text-[#0B0F14] hover:brightness-110 disabled:opacity-50",
    ghost: "border border-slate-700 text-slate-300 hover:bg-slate-800 disabled:opacity-50",
    connected: "bg-connected text-[#0B0F14] hover:brightness-110 disabled:opacity-50",
  };
  return (
    <button
      className={`inline-flex items-center justify-center gap-2 rounded px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed ${styles[variant]} ${className}`}
      {...rest}
    >
      {loading && <Loader2 aria-hidden className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  );
}

export function Field({
  label,
  error,
  hint,
  children,
}: {
  label: string;
  error?: string | null;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium uppercase tracking-wider text-slate-400">
        {label}
      </span>
      {children}
      {error ? (
        <span role="alert" className="mt-1 block text-xs text-emergency">
          {error}
        </span>
      ) : hint ? (
        <span className="mt-1 block text-xs text-slate-500">{hint}</span>
      ) : null}
    </label>
  );
}

export function TextInput({
  className = "",
  ...rest
}: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={`w-full rounded border border-slate-700 bg-base px-3 py-2 text-sm text-slate-200 placeholder:text-slate-600 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary ${className}`}
      {...rest}
    />
  );
}

export function StatusDot({
  tone,
  label,
}: {
  tone: "connected" | "emergency" | "idle" | "queued" | "sent" | "delivered" | "failed" | "simulated";
  label?: string;
}) {
  const colors: Record<string, string> = {
    connected: "bg-connected",
    emergency: "bg-emergency",
    idle: "bg-slate-500",
    queued: "bg-amber-400",
    sent: "bg-primary",
    delivered: "bg-connected",
    failed: "bg-emergency",
    simulated: "bg-violet-400",
  };
  return (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden className={`inline-block h-2 w-2 rounded-full ${colors[tone]}`} />
      {label && <span className="text-xs text-slate-400">{label}</span>}
    </span>
  );
}

export function StateChip({
  status,
}: {
  status: "queued" | "sent" | "delivered" | "failed" | "simulated";
}) {
  const chip: Record<string, string> = {
    queued: "border-amber-500/40 text-amber-400",
    sent: "border-primary/40 text-primary",
    delivered: "border-connected/40 text-connected",
    failed: "border-emergency/40 text-emergency",
    simulated: "border-violet-400/40 text-violet-400",
  };
  return (
    <span
      className={`inline-block rounded border px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider ${chip[status]}`}
    >
      {status}
    </span>
  );
}

export function PrototypeLabel() {
  return (
    <span className="inline-flex items-center gap-1 rounded border border-emergency/40 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-emergency">
      <ShieldAlert aria-hidden className="h-3 w-3" />
      Experimental prototype — not a certified emergency system
    </span>
  );
}

export function EmptyState({ message, hint }: { message: string; hint?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded border border-dashed border-slate-800 px-4 py-8 text-center">
      <Inbox aria-hidden className="h-6 w-6 text-slate-600" />
      <p className="text-sm text-slate-400">{message}</p>
      {hint && <p className="text-xs text-slate-600">{hint}</p>}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex items-start gap-3 rounded border border-emergency/40 bg-emergency/5 p-3">
      <AlertTriangle aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-emergency" />
      <div className="flex-1">
        <p className="text-sm text-slate-200">{message}</p>
        {onRetry && (
          <Button variant="ghost" className="mt-2" onClick={onRetry}>
            Retry
          </Button>
        )}
      </div>
    </div>
  );
}

export function Modal({
  open,
  title,
  children,
  onClose,
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded border border-slate-700 bg-surface p-4"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-[0.2em] text-slate-300">
          {title}
        </h2>
        {children}
      </div>
    </div>
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div aria-hidden className={`animate-pulse rounded bg-slate-800/60 ${className}`} />;
}

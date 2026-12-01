export default function App() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-base text-slate-200">
      <div className="w-full max-w-2xl rounded-lg border border-slate-800 bg-surface p-8 shadow-lg">
        <p className="mb-2 text-xs uppercase tracking-[0.3em] text-primary">
          Emergency Command Centre
        </p>
        <h1 className="mb-3 font-mono text-4xl font-bold text-slate-100">
          DEADNET
        </h1>
        <p className="mb-6 text-sm text-slate-400">
          When the world goes offline, humanity stays connected.
        </p>
        <div className="flex items-center gap-2 text-xs">
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-connected" />
          <span className="text-slate-400">
            Backend: <a className="text-primary hover:underline" href="/api/health" rel="noreferrer">health check</a>
          </span>
        </div>
        <p className="mt-6 border-t border-slate-800 pt-4 text-[10px] leading-relaxed text-slate-500">
          EXPERIMENTAL PROTOTYPE — not a certified emergency communication
          system. Phase 1 scaffold.
        </p>
      </div>
    </main>
  );
}

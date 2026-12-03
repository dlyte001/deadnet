/**
 * Phase 5 / Phase 8 placeholders. Clearly labeled, never fabricated.
 */
import { Construction, Map as MapIcon, Radiation } from "lucide-react";
import { Card, EmptyState, PrototypeLabel } from "../components/ui.js";

export function NetworkMapPlaceholder() {
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="flex items-center gap-2 font-mono text-xl font-bold tracking-widest text-slate-100">
          <MapIcon aria-hidden className="h-5 w-5 text-primary" />
          NETWORK MAP
        </h1>
        <PhaseTag phase="Phase 5" />
      </div>
      <Card>
        <EmptyState
          message="Network topology visualization arrives in Phase 5."
          hint="Will show real connected devices — never simulated nodes mixed with live data."
        />
      </Card>
    </div>
  );
}

export function SurvivalSimulatorPlaceholder() {
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="flex items-center gap-2 font-mono text-xl font-bold tracking-widest text-slate-100">
          <Radiation aria-hidden className="h-5 w-5 text-primary" />
          SURVIVAL SIMULATOR
        </h1>
        <PhaseTag phase="Phase 5" />
      </div>
      <Card>
        <EmptyState
          message="The network resilience simulator arrives in Phase 5."
          hint="Simulated multi-hop routing, node failures and alternative routes — always labeled as simulation, never as a physical mesh."
        />
      </Card>
    </div>
  );
}

export function EmergencyIntelligencePlaceholder() {
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="flex items-center gap-2 font-mono text-xl font-bold tracking-widest text-slate-100">
          <Construction aria-hidden className="h-5 w-5 text-primary" />
          EMERGENCY INTELLIGENCE
        </h1>
        <PhaseTag phase="Phase 8 (P1)" />
        <PrototypeLabel />
      </div>
      <Card>
        <EmptyState
          message="Advisory emergency report classification arrives in Phase 8."
          hint="Classification is advisory only, never auto-downgrades SOS severity, and Ollama stays outside the critical SOS path."
        />
      </Card>
    </div>
  );
}

function PhaseTag({ phase }: { phase: string }) {
  return (
    <span className="rounded border border-slate-700 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-slate-500">
      Not yet implemented · {phase}
    </span>
  );
}

import { useEffect, useState } from "react";
import { AppProvider, useApp } from "./state/store.js";
import { AppShell, PAGES, type PageId } from "./components/AppShell.js";
import { ErrorState, PrototypeLabel } from "./components/ui.js";
import { RegisterScreen } from "./pages/Register.js";
import { Overview } from "./pages/Overview.js";
import { Messages } from "./pages/Messages.js";
import { SosCentre } from "./pages/SosCentre.js";
import { Settings } from "./pages/Settings.js";
import { NetworkMap } from "./pages/NetworkMap.js";
import { SurvivalSimulator } from "./pages/SurvivalSimulator.js";
import { EmergencyIntelligencePlaceholder } from "./pages/Placeholders.js";

function currentPage(): PageId {
  const id = window.location.hash.slice(1);
  return PAGES.find((p) => p.id === id)?.id ?? "overview";
}

export function Application() {
  const { phase, identity, error } = useApp();
  const [page, setPage] = useState<PageId>(currentPage);
  useEffect(() => {
    const change = () => setPage(currentPage());
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);
  if (phase === "booting") return <main className="min-h-screen bg-base p-8 text-slate-200">Loading local records… <PrototypeLabel /></main>;
  if ((!identity || phase === "auth-failed") && page !== "settings") return <><RegisterScreen /><a className="fixed bottom-4 right-4 text-primary" href="#settings">Backend settings</a></>;
  const views = { overview: <Overview />, messages: <Messages />, sos: <SosCentre />, settings: <Settings />, "network-map": <NetworkMap />, intelligence: <EmergencyIntelligencePlaceholder />, simulator: <SurvivalSimulator /> };
  return <AppShell page={page} onNavigate={(id) => { window.location.hash = id; setPage(id); }}>
    {error && <ErrorState message={error} />}
    {views[page]}
  </AppShell>;
}

export default function App() {
  return <AppProvider><Application /></AppProvider>;
}

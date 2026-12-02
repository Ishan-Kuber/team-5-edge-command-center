"use client";

import { useEffect, useState } from "react";
import { Activity, BellRing, Clock3, Gauge, Settings2 } from "lucide-react";
import { useDashboardStore } from "@/lib/store/dashboardStore";

export default function Settings() {
  const minFpsThreshold = useDashboardStore((state) => state.minFpsThreshold);
  const offlineTimeoutMs = useDashboardStore((state) => state.offlineTimeoutMs);
  const setMinFpsThreshold = useDashboardStore((state) => state.setMinFpsThreshold);
  const setOfflineTimeoutMs = useDashboardStore((state) => state.setOfflineTimeoutMs);
  const hydratePersistentState = useDashboardStore((state) => state.hydratePersistentState);
  const [fpsInput, setFpsInput] = useState(String(minFpsThreshold));
  const [timeoutInput, setTimeoutInput] = useState(String(offlineTimeoutMs / 1000));
  useEffect(() => { hydratePersistentState(); }, [hydratePersistentState]);
  useEffect(() => { setFpsInput(String(minFpsThreshold)); }, [minFpsThreshold]);
  useEffect(() => { setTimeoutInput(String(offlineTimeoutMs / 1000)); }, [offlineTimeoutMs]);

  return (
    <main className="space-y-6">
      <section>
        <p className="mb-2 text-xs font-semibold uppercase tracking-[0.2em] text-primary">Workspace / Preferences</p>
        <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">Settings</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground sm:text-base">Configure fleet health thresholds and dashboard behaviour.</p>
      </section>
      <section className="grid max-w-4xl gap-4 lg:grid-cols-2">
        <article className="rounded-xl border border-border bg-card p-5">
          <div className="flex items-center gap-2"><Gauge className="size-4 text-primary"/><h2 className="font-semibold">Minimum FPS threshold</h2></div>
          <p className="mt-2 text-sm text-muted-foreground">Devices below this reported or estimated FPS are highlighted as underperforming.</p>
          <form className="mt-4 flex gap-2" onSubmit={(event) => { event.preventDefault(); const value = Number(fpsInput); if (Number.isFinite(value) && value > 0 && value <= 240) setMinFpsThreshold(value); }}>
            <input aria-label="Minimum FPS" type="number" min="1" max="240" step="0.5" value={fpsInput} onChange={(event) => setFpsInput(event.target.value)} className="control"/>
            <button className="rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground">Save</button>
          </form>
        </article>
        <article className="rounded-xl border border-border bg-card p-5">
          <div className="flex items-center gap-2"><Clock3 className="size-4 text-primary"/><h2 className="font-semibold">Device offline timeout</h2></div>
          <p className="mt-2 text-sm text-muted-foreground">Mark a device offline after it stops sending telemetry for this duration.</p>
          <form className="mt-4 flex gap-2" onSubmit={(event) => { event.preventDefault(); const value = Number(timeoutInput); if (Number.isFinite(value) && value >= 5 && value <= 300) setOfflineTimeoutMs(value * 1000); }}>
            <input aria-label="Offline timeout in seconds" type="number" min="5" max="300" step="1" value={timeoutInput} onChange={(event) => setTimeoutInput(event.target.value)} className="control"/>
            <button className="rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground">Save</button>
          </form>
          <p className="mt-2 text-[11px] text-muted-foreground">Allowed range: 5–300 seconds. Default: 15 seconds.</p>
        </article>
      </section>
      <section className="max-w-4xl rounded-xl border border-border bg-card p-5">
        <div className="flex items-center gap-2"><BellRing className="size-4 text-primary"/><h2 className="font-semibold">Alert and history storage</h2></div>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">Telemetry history, alert rules and alert records are retained in this browser for up to seven days (telemetry) and 2,000 alert records. This survives page refreshes on this browser, but is not shared across operators or devices. A server-side database is required for centralized multi-user persistence.</p>
      </section>
      <section className="max-w-4xl rounded-xl border border-border bg-card p-5">
        <div className="flex items-center gap-2"><Activity className="size-4 text-primary"/><h2 className="font-semibold">System information</h2></div>
        <p className="mt-2 text-sm text-muted-foreground">Command Center Dashboard · Team 5C</p>
      </section>
    </main>
  );
}

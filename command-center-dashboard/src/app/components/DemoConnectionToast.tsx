"use client";

import { useDemoStore } from "@/lib/demo/demo-state-store";
import { AlertTriangle, RotateCw, X } from "lucide-react";

export default function DemoConnectionToast() {
  const isDemoActive = useDemoStore((state) => state.isDemoActive);
  const demoConnectionStatus = useDemoStore((state) => state.demoConnectionStatus);
  const demoNoticeDismissed = useDemoStore((state) => state.demoNoticeDismissed);
  const retryDemoSimulation = useDemoStore((state) => state.retryDemoSimulation);
  const dismissDemoNotice = useDemoStore((state) => state.dismissDemoNotice);
  const demoElapsedSeconds = useDemoStore((state) => state.demoElapsedSeconds);

  if (!isDemoActive || demoNoticeDismissed || demoConnectionStatus === "idle") {
    return null;
  }

  const isFailure = demoConnectionStatus === "failed";

  return (
    <aside
      className={`fixed bottom-4 right-4 z-[1350] w-[min(26rem,calc(100vw-2rem))] rounded-2xl border p-4 shadow-2xl backdrop-blur-xl ${
        isFailure
          ? "border-destructive/60 bg-card/95"
          : "border-amber-500/60 bg-card/95"
      }`}
      role={isFailure ? "alert" : "status"}
      aria-live={isFailure ? "assertive" : "polite"}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span
            className={`grid size-9 shrink-0 place-items-center rounded-xl ${
              isFailure
                ? "bg-destructive/10 text-destructive"
                : "bg-amber-500/10 text-amber-500"
            }`}
          >
            {isFailure ? (
              <AlertTriangle className="size-4" aria-hidden="true" />
            ) : (
              <RotateCw className="size-4 animate-spin" aria-hidden="true" />
            )}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Simulated Link
              </span>
              <span className="text-[11px] tabular-nums text-muted-foreground">
                {demoElapsedSeconds}s elapsed
              </span>
            </div>
            <p className="mt-1 text-sm font-semibold text-foreground">
              {isFailure
                ? "Simulated: Team 5B MQTT Broker Unavailable"
                : "Simulated: Attempting connection to Team 5B…"}
            </p>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              {isFailure
                ? "Simulated endpoint timeout at 60s. Live broker URL from Team 5B has not been supplied yet. Real consumers remain uncalled."
                : "Simulated reconnect notice after 30s delay. Dashboard is running autonomous Pune edge fleet simulation."}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={dismissDemoNotice}
          aria-label="Dismiss simulated notice"
          className="grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="size-3.5" aria-hidden="true" />
        </button>
      </div>

      {isFailure && (
        <div className="mt-3 flex items-center gap-2 pt-1">
          <button
            type="button"
            onClick={retryDemoSimulation}
            className="inline-flex min-h-8 items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 text-xs font-semibold text-destructive transition-colors hover:bg-destructive/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <RotateCw className="size-3.5" aria-hidden="true" />
            Retry demo simulation
          </button>
          <span className="text-[11px] text-muted-foreground">
            (Resets demo timeline only; no real network request)
          </span>
        </div>
      )}
    </aside>
  );
}


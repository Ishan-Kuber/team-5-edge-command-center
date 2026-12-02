"use client";

import { useDemoStore } from "@/lib/demo/demo-state-store";
import { AlertCircle, FastForward, Power, Radio, RefreshCw, Sparkles } from "lucide-react";

export default function DemoControlBanner() {
  const isDemoActive = useDemoStore((state) => state.isDemoActive);
  const toggleDemo = useDemoStore((state) => state.toggleDemo);
  const demoElapsedSeconds = useDemoStore((state) => state.demoElapsedSeconds);
  const demoConnectionStatus = useDemoStore((state) => state.demoConnectionStatus);
  const retryDemoSimulation = useDemoStore((state) => state.retryDemoSimulation);
  const reconnectDelaySeconds = useDemoStore((state) => state.reconnectDelaySeconds);
  const failureDelaySeconds = useDemoStore((state) => state.failureDelaySeconds);

  return (
    <aside
      aria-label="Demo and Simulation Controls"
      className="rounded-xl border border-primary/30 bg-card/95 p-3.5 shadow-sm backdrop-blur-md sm:p-4"
    >
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-start gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
            <Sparkles className="size-4 animate-pulse" aria-hidden="true" />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/40 bg-primary/10 px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wider text-primary">
                Demo / Simulation
              </span>
              <span className="text-xs font-medium text-muted-foreground">
                Targeted for Team 5B Integration
              </span>
            </div>
            <p className="mt-1 text-xs leading-5 text-muted-foreground sm:text-sm">
              <strong className="text-foreground">Awaiting Team 5B Endpoint:</strong> Demonstrating dynamic edge telemetry with a 5-camera Pune fleet. Once Team 5B supplies the MQTT broker URL, live ingestion activates seamlessly without code changes.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
          <div className="inline-flex items-center gap-2 rounded-lg border border-border bg-muted px-3 py-1.5 text-xs">
            <Radio className="size-3.5 text-primary" aria-hidden="true" />
            <span className="text-muted-foreground">Simulated Timeline:</span>
            <span className="font-mono font-semibold tabular-nums text-foreground">
              {demoElapsedSeconds}s
            </span>
            <span className="text-muted-foreground">
              {demoConnectionStatus === "failed" ? (
                <span className="font-medium text-destructive">· Fail Notice (60s)</span>
              ) : demoConnectionStatus === "attempting" ? (
                <span className="font-medium text-amber-500">· Retry Notice (30s)</span>
              ) : (
                <span className="text-muted-foreground">· Connecting…</span>
              )}
            </span>
          </div>

          {/* Jump to 30s Reconnect Test button for judges */}
          <button
            type="button"
            onClick={() => {
              useDemoStore.setState({
                isDemoActive: true,
                demoElapsedSeconds: reconnectDelaySeconds,
                demoConnectionStatus: "attempting",
                demoNoticeDismissed: false,
              });
            }}
            title="Fast-forward simulation timer to 30s to preview reconnect toast"
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <FastForward className="size-3.5 text-amber-500" aria-hidden="true" />
            Test 30s Toast
          </button>

          {/* Jump to 60s Failure Test button for judges */}
          <button
            type="button"
            onClick={() => {
              useDemoStore.setState({
                isDemoActive: true,
                demoElapsedSeconds: failureDelaySeconds,
                demoConnectionStatus: "failed",
                demoNoticeDismissed: false,
              });
            }}
            title="Fast-forward simulation timer to 60s to preview persistent failure & retry action"
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <AlertCircle className="size-3.5 text-destructive" aria-hidden="true" />
            Test 60s Failure
          </button>

          {/* Reset Demo Simulation */}
          <button
            type="button"
            onClick={retryDemoSimulation}
            title="Reset simulated timeline to 0s"
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <RefreshCw className="size-3.5" aria-hidden="true" />
            Reset Demo
          </button>

          {/* Toggle Demo Mode ON / OFF */}
          <button
            type="button"
            onClick={toggleDemo}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              isDemoActive
                ? "bg-primary text-primary-foreground hover:opacity-90"
                : "border border-border bg-muted text-muted-foreground hover:bg-card hover:text-foreground"
            }`}
          >
            <Power className="size-3.5" aria-hidden="true" />
            {isDemoActive ? "Demo: Active" : "Demo: Paused"}
          </button>
        </div>
      </div>
    </aside>
  );
}

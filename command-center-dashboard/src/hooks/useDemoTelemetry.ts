"use client";

import { useEffect } from "react";
import { useDashboardStore } from "@/lib/store/dashboardStore";
import { useDemoStore } from "@/lib/demo/demo-state-store";
import { generatePuneDemoBatch } from "@/lib/demo/demo-telemetry-engine";

export function useDemoTelemetry() {
  const isDemoActive = useDemoStore((state) => state.isDemoActive);
  const mockIntervalMs = useDemoStore((state) => state.mockIntervalMs);
  const tickDemoTimer = useDemoStore((state) => state.tickDemoTimer);
  const processTelemetry = useDashboardStore((state) => state.processTelemetry);
  const liveFeed = useDashboardStore((state) => state.mqttConnected || state.wsConnected);

  // Telemetry emission interval
  useEffect(() => {
    // Never mix demo data into a live feed.
    if (!isDemoActive || liveFeed) return;

    // Initial batch load immediately
    const initialBatch = generatePuneDemoBatch();
    for (const msg of initialBatch) {
      processTelemetry(msg);
    }

    const telemetryTimer = window.setInterval(() => {
      const batch = generatePuneDemoBatch();
      for (const msg of batch) {
        processTelemetry(msg);
      }
    }, mockIntervalMs);

    return () => {
      window.clearInterval(telemetryTimer);
    };
  }, [isDemoActive, liveFeed, mockIntervalMs, processTelemetry]);

  // Demo connection timeline clock (ticks every 1s)
  useEffect(() => {
    if (!isDemoActive) return;

    const clockTimer = window.setInterval(() => {
      tickDemoTimer();
    }, 1000);

    return () => {
      window.clearInterval(clockTimer);
    };
  }, [isDemoActive, tickDemoTimer]);
}

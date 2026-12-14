import { beforeEach, describe, expect, it } from "vitest";
import { useDashboardStore } from "@/lib/store/dashboardStore";
import type { AlertRule, TelemetryMessage } from "@/lib/types";

const T0 = Date.UTC(2026, 11, 15, 12, 0, 0);

const message = (deviceId: string, timestamp: number, confidences: number[], classLabel = "dead_crop"): TelemetryMessage => ({
  deviceId,
  timestamp,
  location: { lat: 18.5204, lng: 73.8567 },
  detections: confidences.map((confidence) => ({
    classLabel, confidence, boundingBox: { x: 0, y: 0, width: 0.5, height: 0.5 },
  })),
  metrics: { fps: 12, latencyMs: 40, status: "online" },
});

const countRule = (id: string, patch: Partial<AlertRule> = {}): AlertRule => ({
  id,
  name: `rule ${id}`,
  metricType: "detection_count",
  operator: "gte",
  threshold: 1,
  timeWindowMs: 60_000,
  severity: "warning",
  silencedUntil: null,
  ...patch,
});

function resetStore() {
  const state = useDashboardStore.getState();
  useDashboardStore.setState({
    devices: {},
    telemetryBuffer: [],
    alerts: [],
    alertRules: [],
    aggregations: {},
    rollups: new (state.rollups.constructor as new () => typeof state.rollups)(),
    rollupVersion: 0,
    maxBufferSize: 10_000,
  });
}

describe("dashboard store", () => {
  beforeEach(resetStore);

  // Property 19: after deletion, no further alerts reference the rule.
  it("stops generating alerts for a deleted rule", () => {
    const store = useDashboardStore.getState();
    store.addAlertRule(countRule("r-del"));
    useDashboardStore.getState().processTelemetry(message("edge-a", T0, [0.9]));
    expect(useDashboardStore.getState().alerts.filter((a) => a.ruleId === "r-del")).toHaveLength(1);

    useDashboardStore.getState().deleteAlertRule("r-del");
    useDashboardStore.getState().processTelemetry(message("edge-a", T0 + 120_000, [0.9]));
    useDashboardStore.getState().processTelemetry(message("edge-a", T0 + 240_000, [0.9]));
    expect(useDashboardStore.getState().alerts.filter((a) => a.ruleId === "r-del")).toHaveLength(1);
  });

  it("class-count rules fire only for the configured class", () => {
    useDashboardStore.getState().addAlertRule(countRule("r-short", { metricType: "class_count", classLabel: "short", threshold: 1 }));
    useDashboardStore.getState().processTelemetry(message("edge-a", T0, [0.9, 0.8], "dead_crop"));
    expect(useDashboardStore.getState().alerts.some((a) => a.ruleId === "r-short")).toBe(false);

    useDashboardStore.getState().processTelemetry(message("edge-a", T0 + 1000, [0.7], "short"));
    expect(useDashboardStore.getState().alerts.some((a) => a.ruleId === "r-short")).toBe(true);
  });

  it("builds per-device stats from every message, not only the latest", () => {
    useDashboardStore.getState().processTelemetry(message("edge-a", T0, [0.5, 0.7]));
    useDashboardStore.getState().processTelemetry(message("edge-a", T0 + 1000, [0.9]));
    const device = useDashboardStore.getState().devices["edge-a"];
    expect(device.detectionCount).toBe(3);
    expect(device.avgConfidence).toBeCloseTo((0.5 + 0.7 + 0.9) / 3);
  });

  it("exposes rollups that change with each message", () => {
    const before = useDashboardStore.getState().rollupVersion;
    useDashboardStore.getState().processTelemetry(message("edge-a", T0, [0.5]));
    expect(useDashboardStore.getState().rollupVersion).toBeGreaterThan(before);
    expect(useDashboardStore.getState().rollups.totals(T0 - 1000, T0 + 1000).detections).toBe(1);
  });

  it("keeps the 1-hour aggregation complete even after the raw buffer is trimmed", () => {
    const store = useDashboardStore.getState();
    store.processTelemetry(message("edge-a", T0 - 50 * 60_000, [0.9, 0.9]));
    useDashboardStore.setState({ maxBufferSize: 1 });
    useDashboardStore.getState().processTelemetry(message("edge-a", T0, [0.5]));
    const hour = useDashboardStore.getState().aggregations[60 * 60_000];
    expect(hour.detectionCount).toBe(3);
  });

  // Throughput guard for the live path. The raw-buffer windows still scan the
  // buffer per message, so this bounds the cost at the expected stream rate.
  it("processes a 6 messages/second stream for ten minutes well within budget", () => {
    const started = performance.now();
    for (let i = 0; i < 3600; i++) {
      const device = `edge-${i % 6}`;
      useDashboardStore.getState().processTelemetry(message(device, T0 + i * 166, [0.4 + (i % 5) * 0.1]));
    }
    const elapsed = performance.now() - started;
    expect(useDashboardStore.getState().telemetryBuffer.length).toBe(3600);
    expect(elapsed).toBeLessThan(10_000);
  });
});

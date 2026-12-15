import { create } from "zustand";
import type { TelemetryMessage, Alert, AlertRule, DeviceState } from "../types";
import {
  aggregateByTimeWindow,
  metricsFromTotals,
  TIME_WINDOWS,
  type TimeWindowMetrics,
} from "../aggregation/time-window";
import { evaluateRule } from "../alerts/engine";
import { acknowledgeAlert as ackAlert, silenceRule as silRule, countUnacknowledgedAlerts } from "../alerts/management";
import { DEFAULT_MIN_FPS, DEFAULT_OFFLINE_TIMEOUT_MS, MAX_OFFLINE_TIMEOUT_MS, MIN_OFFLINE_TIMEOUT_MS } from "../devices/monitor";
import { deriveDeviceStates } from "../devices/derive";
import { RollupStore, ROLLUP_RETENTION_MS, rollupsFromMessages } from "../history/rollups";

interface DashboardStore {
  mqttConnected: boolean;
  devices: Record<string, DeviceState>;
  offlineTimeoutMs: number;
  minFpsThreshold: number;
  setMinFpsThreshold: (value: number) => void;
  setOfflineTimeoutMs: (value: number) => void;
  /** Raw messages for minute-scale windows (1m, 5m, 15m) and recent records. */
  telemetryBuffer: TelemetryMessage[];
  maxBufferSize: number;
  /** Long-term per-device totals for 1h, 24h and history charts. */
  rollups: RollupStore;
  /** Changes whenever rollups change, so views can re-query. */
  rollupVersion: number;
  aggregations: Record<number, TimeWindowMetrics>;
  selectedTimeWindow: number;
  alertRules: AlertRule[];
  alerts: Alert[];
  maxAlertHistory: number;
  setMqttConnected: (v: boolean) => void;
  hydratePersistentState: () => void;
  processTelemetry: (message: TelemetryMessage) => void;
  clearTelemetryBuffer: () => void;
  updateDeviceStatus: (deviceId: string, status: DeviceState["status"]) => void;
  markDeviceOffline: (deviceId: string) => void;
  refreshDeviceStatuses: (now?: number) => void;
  computeAggregations: () => void;
  selectTimeWindow: (windowMs: number) => void;
  getCurrentAggregation: () => TimeWindowMetrics | null;
  addAlertRule: (rule: AlertRule) => void;
  deleteAlertRule: (ruleId: string) => void;
  acknowledgeAlert: (alertId: string, userId: string) => void;
  silenceAlertRule: (ruleId: string, durationMs: number) => void;
  clearAlerts: () => void;
  getUnacknowledgedAlertCount: () => number;
  getAggregationByWindow: (windowMs: number) => TimeWindowMetrics | null;
  getAlertsByRule: (ruleId: string) => Alert[];
  getActivAlerts: () => Alert[];
}

const WINDOWS = Object.values(TIME_WINDOWS);
/** Windows at or above this length are computed from rollups, not the raw buffer. */
const ROLLUP_WINDOW_MIN_MS = TIME_WINDOWS.ONE_HOUR;
const DEDUPE_WINDOW_MS = 60_000;
const DEVICE_STATS_MS = 24 * 60 * 60 * 1000;
const STORAGE_KEY = "command-center-dashboard-v1";
const SAVE_BUFFER_MS = 5_000;
/** Raw messages persisted across reloads: enough for the 15-minute windows. */
const PERSIST_RAW_MS = 15 * 60 * 1000;
const PERSIST_RAW_MAX = 3_000;
const PERSIST_ALERTS_MAX = 2_000;

let persistScheduled = false;
let latestPersist: (() => void) | null = null;

/**
 * Saves are throttled to at most one every SAVE_BUFFER_MS, so a busy stream
 * does not re-serialize the full history on every message.
 */
function schedulePersist(snapshot: () => void) {
  latestPersist = snapshot;
  if (persistScheduled || typeof window === "undefined") return;
  persistScheduled = true;
  setTimeout(() => {
    persistScheduled = false;
    latestPersist?.();
    latestPersist = null;
  }, SAVE_BUFFER_MS);
}

function writeSave(payload: {
  telemetry: TelemetryMessage[];
  rollups: RollupStore;
  alertRules: AlertRule[];
  alerts: Alert[];
}) {
  try {
    const now = Date.now();
    const cutoff = now - PERSIST_RAW_MS;
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        version: 2,
        // Frame thumbnails are large (~25 KB each) and would exhaust localStorage; keep them in memory only.
        telemetry: payload.telemetry.filter((m) => m.timestamp >= cutoff).slice(-PERSIST_RAW_MAX)
          .map((m) => ({ ...m, frameThumbnailJpegB64: undefined })),
        rollups: payload.rollups.toArray(),
        alertRules: payload.alertRules,
        alerts: payload.alerts.slice(-PERSIST_ALERTS_MAX),
      }),
    );
  } catch (error) {
    console.warn("Unable to persist dashboard history; browser storage may be full.", error);
  }
}

function persistState(
  state: { telemetryBuffer: TelemetryMessage[]; rollups: RollupStore; alertRules: AlertRule[]; alerts: Alert[] },
) {
  if (typeof window === "undefined") return;
  schedulePersist(() => writeSave({ ...state, telemetry: state.telemetryBuffer }));
}

/** Metrics for one window: raw buffer for short windows, rollups for 1h and longer. */
function metricsForWindow(
  windowMs: number,
  now: number,
  buffer: TelemetryMessage[],
  rollups: RollupStore,
  deviceId: string | null,
): TimeWindowMetrics {
  if (windowMs >= ROLLUP_WINDOW_MIN_MS) {
    return metricsFromTotals(rollups.totals(now - windowMs, now, deviceId), windowMs, now);
  }
  const scoped = deviceId ? buffer.filter((m) => m.deviceId === deviceId) : buffer;
  return aggregateByTimeWindow(scoped, windowMs, now);
}

export const useDashboardStore = create<DashboardStore>((set, get) => ({
  mqttConnected: false,
  devices: {},
  offlineTimeoutMs: DEFAULT_OFFLINE_TIMEOUT_MS,
  minFpsThreshold: DEFAULT_MIN_FPS,
  telemetryBuffer: [],
  maxBufferSize: 2_000,
  rollups: new RollupStore(),
  rollupVersion: 0,
  aggregations: {},
  selectedTimeWindow: TIME_WINDOWS.ONE_MINUTE,
  alertRules: [],
  alerts: [],
  maxAlertHistory: 2_000,

  setMqttConnected: (v) => set({ mqttConnected: v }),

  setMinFpsThreshold: (value) => {
    const next = Math.max(0, Math.min(240, value));
    if (typeof window !== "undefined") window.localStorage.setItem("command-center-min-fps", String(next));
    set({ minFpsThreshold: next });
  },

  setOfflineTimeoutMs: (value) => {
    const next = Math.max(MIN_OFFLINE_TIMEOUT_MS, Math.min(MAX_OFFLINE_TIMEOUT_MS, value));
    if (typeof window !== "undefined") window.localStorage.setItem("command-center-offline-timeout", String(next));
    set({ offlineTimeoutMs: next });
  },

  hydratePersistentState: () => {
    if (typeof window === "undefined") return;
    try {
      const configuredFps = Number(window.localStorage.getItem("command-center-min-fps"));
      const configuredTimeout = Number(window.localStorage.getItem("command-center-offline-timeout"));
      const minFpsThreshold = Number.isFinite(configuredFps) && configuredFps > 0 ? configuredFps : get().minFpsThreshold;
      const offlineTimeoutMs = Number.isFinite(configuredTimeout) && configuredTimeout >= MIN_OFFLINE_TIMEOUT_MS
        ? configuredTimeout
        : get().offlineTimeoutMs;

      const raw = window.localStorage.getItem(STORAGE_KEY);
      const saved = raw ? (JSON.parse(raw) as {
        version?: number;
        telemetry?: TelemetryMessage[];
        rollups?: unknown;
        alertRules?: AlertRule[];
        alerts?: Alert[];
      }) : null;

      const now = Date.now();
      const rawCutoff = now - PERSIST_RAW_MS;
      const savedTelemetry = Array.isArray(saved?.telemetry)
        ? saved!.telemetry!.filter((m) => Number.isFinite(m.timestamp))
        : [];

      // Version 1 saves hold only raw messages; rebuild rollups from them.
      const rollups = saved?.version === 2
        ? RollupStore.fromArray(saved.rollups, now)
        : rollupsFromMessages(savedTelemetry.filter((m) => m.timestamp >= now - ROLLUP_RETENTION_MS));

      const telemetry = savedTelemetry.filter((m) => m.timestamp >= rawCutoff).slice(-PERSIST_RAW_MAX);
      const aggregations: Record<number, TimeWindowMetrics> = {};
      for (const windowMs of WINDOWS) aggregations[windowMs] = metricsForWindow(windowMs, now, telemetry, rollups, null);

      set({
        minFpsThreshold,
        offlineTimeoutMs,
        telemetryBuffer: telemetry,
        rollups,
        rollupVersion: rollups.version,
        devices: deriveDeviceStates(telemetry, now, offlineTimeoutMs, rollups),
        aggregations,
        alertRules: Array.isArray(saved?.alertRules) ? saved!.alertRules! : [],
        alerts: Array.isArray(saved?.alerts) ? saved!.alerts!.slice(-PERSIST_ALERTS_MAX) : [],
      });
    } catch (error) {
      console.warn("Could not restore saved dashboard data.", error);
    }
  },

  processTelemetry: (message) => set((state) => {
    const now = message.timestamp;
    const buffer = [...state.telemetryBuffer, message].slice(-state.maxBufferSize);

    const rollups = state.rollups;
    rollups.record(message);
    rollups.maintain(now);

    // Per-device stats, 24h: detection count and average confidence.
    const deviceTotals = rollups.totals(now - DEVICE_STATS_MS, now, message.deviceId);
    const deviceAvg = deviceTotals.detections > 0 ? deviceTotals.confidenceSum / deviceTotals.detections : 0;
    const device: DeviceState = {
      deviceId: message.deviceId,
      status: "online",
      lastSeen: message.timestamp,
      fps: message.metrics.fps,
      latencyMs: message.metrics.latencyMs,
      location: message.location,
      detections: message.detections,
      detectionCount: deviceTotals.detections,
      avgConfidence: deviceAvg,
      locationSource: message.locationSource,
      fpsSource: message.fpsSource,
    };

    const aggregations: Record<number, TimeWindowMetrics> = {};
    for (const windowMs of WINDOWS) aggregations[windowMs] = metricsForWindow(windowMs, now, buffer, rollups, null);

    const generated: Alert[] = [];
    for (const rule of state.alertRules) {
      if (rule.metricType === "detection_rate") {
        const targetIds = rule.deviceId && rule.deviceId !== "all"
          ? [rule.deviceId]
          : Object.keys({ ...state.devices, [message.deviceId]: device });
        for (const targetId of targetIds) {
          const metrics = metricsForWindow(rule.timeWindowMs, now, buffer, rollups, targetId);
          const candidate = evaluateRule({ ...rule, deviceId: targetId }, metrics, now);
          if (!candidate) continue;
          const duplicate = state.alerts.some((a) => a.ruleId === rule.id && a.deviceId === targetId && now - a.timestamp < DEDUPE_WINDOW_MS);
          if (!duplicate) generated.push(candidate);
        }
      } else {
        const metrics = metricsForWindow(rule.timeWindowMs, now, buffer, rollups, null);
        const candidate = evaluateRule(rule, metrics, now);
        if (!candidate) continue;
        const duplicate = state.alerts.some((a) => a.ruleId === rule.id && !a.deviceId && now - a.timestamp < DEDUPE_WINDOW_MS);
        if (!duplicate) generated.push(candidate);
      }
    }

    const alerts = [...state.alerts, ...generated].slice(-state.maxAlertHistory);
    persistState({ telemetryBuffer: buffer, rollups, alertRules: state.alertRules, alerts });
    return {
      devices: { ...state.devices, [message.deviceId]: device },
      telemetryBuffer: buffer,
      rollupVersion: rollups.version,
      aggregations,
      alerts,
    };
  }),

  clearTelemetryBuffer: () => set({ telemetryBuffer: [], aggregations: {} }),

  updateDeviceStatus: (deviceId, status) => set((s) => {
    const d = s.devices[deviceId];
    return d ? { devices: { ...s.devices, [deviceId]: { ...d, status } } } : s;
  }),

  markDeviceOffline: (deviceId) => get().updateDeviceStatus(deviceId, "offline"),

  refreshDeviceStatuses: (now = Date.now()) => set((s) => {
    let changed = false;
    const devices = { ...s.devices };
    for (const [id, d] of Object.entries(s.devices)) {
      const status = now - d.lastSeen <= s.offlineTimeoutMs ? "online" : "offline";
      if (d.status !== status) {
        devices[id] = { ...d, status };
        changed = true;
      }
    }
    return changed ? { devices } : s;
  }),

  computeAggregations: () => set((s) => {
    const now = Date.now();
    const aggregations: Record<number, TimeWindowMetrics> = {};
    for (const windowMs of WINDOWS) aggregations[windowMs] = metricsForWindow(windowMs, now, s.telemetryBuffer, s.rollups, null);
    return { aggregations };
  }),

  selectTimeWindow: (v) => set({ selectedTimeWindow: v }),
  getCurrentAggregation: () => {
    const s = get();
    return s.aggregations[s.selectedTimeWindow] ?? null;
  },
  getAggregationByWindow: (v) => get().aggregations[v] ?? null,

  addAlertRule: (rule) => set((s) => {
    const alertRules = [...s.alertRules, rule];
    persistState({ telemetryBuffer: s.telemetryBuffer, rollups: s.rollups, alertRules, alerts: s.alerts });
    return { alertRules };
  }),

  deleteAlertRule: (id) => set((s) => {
    const alertRules = s.alertRules.filter((r) => r.id !== id);
    persistState({ telemetryBuffer: s.telemetryBuffer, rollups: s.rollups, alertRules, alerts: s.alerts });
    return { alertRules };
  }),

  acknowledgeAlert: (id, userId) => set((s) => {
    const alerts = s.alerts.map((a) => (a.id === id ? ackAlert(a, userId) : a));
    persistState({ telemetryBuffer: s.telemetryBuffer, rollups: s.rollups, alertRules: s.alertRules, alerts });
    return { alerts };
  }),

  silenceAlertRule: (id, durationMs) => set((s) => {
    const alertRules = s.alertRules.map((r) => (r.id === id ? silRule(r, durationMs) : r));
    persistState({ telemetryBuffer: s.telemetryBuffer, rollups: s.rollups, alertRules, alerts: s.alerts });
    return { alertRules };
  }),

  clearAlerts: () => set((s) => {
    persistState({ telemetryBuffer: s.telemetryBuffer, rollups: s.rollups, alertRules: s.alertRules, alerts: [] });
    return { alerts: [] };
  }),

  getUnacknowledgedAlertCount: () => countUnacknowledgedAlerts(get().alerts),
  getAlertsByRule: (id) => get().alerts.filter((a) => a.ruleId === id),
  getActivAlerts: () => get().alerts.filter((a) => !a.acknowledged && a.timestamp > Date.now() - 86_400_000),
}));

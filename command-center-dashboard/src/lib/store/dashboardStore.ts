import { create } from "zustand";
import type { TelemetryMessage, Alert, AlertRule, DeviceState } from "../types";
import { aggregateByTimeWindow, TIME_WINDOWS, type TimeWindowMetrics } from "../aggregation/time-window";
import { evaluateRule } from "../alerts/engine";
import { acknowledgeAlert as ackAlert, silenceRule as silRule, countUnacknowledgedAlerts } from "../alerts/management";

interface DashboardStore {
  mqttConnected: boolean; wsConnected: boolean; devices: Record<string, DeviceState>;
  offlineTimeoutMs: number; minFpsThreshold: number; setMinFpsThreshold: (value: number) => void; setOfflineTimeoutMs: (value: number) => void; telemetryBuffer: TelemetryMessage[]; maxBufferSize: number;
  aggregations: Record<number, TimeWindowMetrics>; selectedTimeWindow: number;
  alertRules: AlertRule[]; alerts: Alert[]; maxAlertHistory: number;
  setMqttConnected: (v: boolean) => void; setWsConnected: (v: boolean) => void;
  hydratePersistentState: () => void;
  processTelemetry: (message: TelemetryMessage) => void; clearTelemetryBuffer: () => void;
  updateDeviceStatus: (deviceId: string, status: DeviceState["status"]) => void;
  markDeviceOffline: (deviceId: string) => void; refreshDeviceStatuses: (now?: number) => void;
  computeAggregations: () => void; selectTimeWindow: (windowMs: number) => void;
  getCurrentAggregation: () => TimeWindowMetrics | null;
  addAlertRule: (rule: AlertRule) => void; deleteAlertRule: (ruleId: string) => void;
  acknowledgeAlert: (alertId: string, userId: string) => void;
  silenceAlertRule: (ruleId: string, durationMs: number) => void;
  clearAlerts: () => void; getUnacknowledgedAlertCount: () => number;
  getAggregationByWindow: (windowMs: number) => TimeWindowMetrics | null;
  getAlertsByRule: (ruleId: string) => Alert[]; getActivAlerts: () => Alert[];
}

const WINDOWS = Object.values(TIME_WINDOWS);
const DEDUPE_WINDOW_MS = 60_000;
const STORAGE_KEY = "command-center-dashboard-v1";
const HISTORY_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
let persistTimer: ReturnType<typeof setTimeout> | null = null;

function persistState(state: Pick<DashboardStore, "telemetryBuffer" | "alertRules" | "alerts">) {
  if (typeof window === "undefined") return;
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    try {
      const cutoff = Date.now() - HISTORY_RETENTION_MS;
      const telemetry = state.telemetryBuffer.filter((message) => message.timestamp >= cutoff).slice(-10_000);
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({
        version: 1,
        telemetry,
        alertRules: state.alertRules,
        alerts: state.alerts.slice(-2_000),
      }));
    } catch (error) {
      console.warn("Unable to persist dashboard history; browser storage may be full.", error);
    }
  }, 400);
}

export const useDashboardStore = create<DashboardStore>((set, get) => ({
  mqttConnected: false, wsConnected: false, devices: {}, offlineTimeoutMs: 15_000, minFpsThreshold: 20,
  telemetryBuffer: [], maxBufferSize: 10_000, aggregations: {},
  selectedTimeWindow: TIME_WINDOWS.ONE_MINUTE, alertRules: [], alerts: [], maxAlertHistory: 2_000,
  setMqttConnected: (v) => set({ mqttConnected: v }),
  setWsConnected: (v) => set({ wsConnected: v }),
  setMinFpsThreshold: (value) => {
    const next = Math.max(0, Math.min(240, value));
    if (typeof window !== "undefined") window.localStorage.setItem("command-center-min-fps", String(next));
    set({ minFpsThreshold: next });
  },
  setOfflineTimeoutMs: (value) => {
    const next = Math.max(5_000, Math.min(300_000, value));
    if (typeof window !== "undefined") window.localStorage.setItem("command-center-offline-timeout", String(next));
    set({ offlineTimeoutMs: next });
  },
  hydratePersistentState: () => {
    if (typeof window === "undefined") return;
    try {
      const configuredFps = Number(window.localStorage.getItem("command-center-min-fps"));
      const configuredTimeout = Number(window.localStorage.getItem("command-center-offline-timeout"));
      if (Number.isFinite(configuredFps) && configuredFps > 0) set({ minFpsThreshold: configuredFps });
      if (Number.isFinite(configuredTimeout) && configuredTimeout >= 5_000) set({ offlineTimeoutMs: configuredTimeout });
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw) as { version?: number; telemetry?: TelemetryMessage[]; alertRules?: AlertRule[]; alerts?: Alert[] };
      if (saved.version !== 1) return;
      const cutoff = Date.now() - HISTORY_RETENTION_MS;
      const telemetry = Array.isArray(saved.telemetry)
        ? saved.telemetry.filter((message) => Number.isFinite(message.timestamp) && message.timestamp >= cutoff).slice(-10_000)
        : [];
      const devices: Record<string, DeviceState> = {};
      for (const message of telemetry) {
        const count = message.detections.length;
        const deviceDetections = telemetry.filter((item) => item.deviceId === message.deviceId && item.timestamp >= Date.now() - 24 * 60 * 60 * 1000).flatMap((item) => item.detections);
        const avgConfidence = deviceDetections.length ? deviceDetections.reduce((sum, detection) => sum + detection.confidence, 0) / deviceDetections.length : 0;
        devices[message.deviceId] = {
          deviceId: message.deviceId, status: Date.now() - message.timestamp <= 15_000 ? "online" : "offline",
          lastSeen: message.timestamp, fps: message.metrics.fps, latencyMs: message.metrics.latencyMs,
          location: message.location, detections: message.detections, detectionCount: deviceDetections.length || count, avgConfidence,
          locationSource: message.locationSource, fpsSource: message.fpsSource,
        };
      }
      const aggregations: Record<number, TimeWindowMetrics> = {};
      for (const windowMs of WINDOWS) aggregations[windowMs] = aggregateByTimeWindow(telemetry, windowMs);
      set({
        telemetryBuffer: telemetry, devices, aggregations,
        alertRules: Array.isArray(saved.alertRules) ? saved.alertRules : [],
        alerts: Array.isArray(saved.alerts) ? saved.alerts.slice(-2_000) : [],
      });
    } catch (error) {
      console.warn("Could not restore saved dashboard data.", error);
    }
  },
  processTelemetry: (message) => set((state) => {
    const n = message.detections.length;
    const avgConfidence = n ? message.detections.reduce((sum, d) => sum + d.confidence, 0) / n : 0;
    const buffer = [...state.telemetryBuffer, message].slice(-state.maxBufferSize);
    const deviceWindow = buffer.filter((item) => item.deviceId === message.deviceId && item.timestamp >= message.timestamp - 24 * 60 * 60 * 1000);
    const deviceDetections = deviceWindow.flatMap((item) => item.detections);
    const deviceAvgConfidence = deviceDetections.length
      ? deviceDetections.reduce((sum, detection) => sum + detection.confidence, 0) / deviceDetections.length
      : avgConfidence;
    const device: DeviceState = {
      deviceId: message.deviceId, status: "online", lastSeen: message.timestamp,
      fps: message.metrics.fps, latencyMs: message.metrics.latencyMs, location: message.location,
      detections: message.detections, detectionCount: deviceDetections.length, avgConfidence: deviceAvgConfidence,
      locationSource: message.locationSource, fpsSource: message.fpsSource,
    };
    const aggregations: Record<number, TimeWindowMetrics> = {};
    for (const windowMs of WINDOWS) aggregations[windowMs] = aggregateByTimeWindow(buffer, windowMs, message.timestamp);
    const generated: Alert[] = [];
    for (const rule of state.alertRules) {
      if (rule.metricType === "detection_rate") {
        const targetIds = rule.deviceId && rule.deviceId !== "all" ? [rule.deviceId] : Object.keys({ ...state.devices, [message.deviceId]: device });
        for (const targetId of targetIds) {
          const deviceMessages = buffer.filter((item) => item.deviceId === targetId);
          const ruleMetrics = aggregateByTimeWindow(deviceMessages, rule.timeWindowMs, message.timestamp);
          const candidate = evaluateRule({ ...rule, deviceId: targetId }, ruleMetrics, message.timestamp) as Alert | null;
          if (!candidate) continue;
          const duplicate = state.alerts.some((a) => a.ruleId === rule.id && a.deviceId === targetId && message.timestamp - a.timestamp < DEDUPE_WINDOW_MS);
          if (!duplicate) generated.push(candidate);
        }
      } else {
        const ruleMetrics = aggregateByTimeWindow(buffer, rule.timeWindowMs, message.timestamp);
        const candidate = evaluateRule(rule, ruleMetrics, message.timestamp) as Alert | null;
        if (!candidate) continue;
        const duplicate = state.alerts.some((a) => a.ruleId === rule.id && !a.deviceId && message.timestamp - a.timestamp < DEDUPE_WINDOW_MS);
        if (!duplicate) generated.push(candidate);
      }
    }
    const next = {
      devices: { ...state.devices, [message.deviceId]: device }, telemetryBuffer: buffer,
      aggregations, alerts: [...state.alerts, ...generated].slice(-state.maxAlertHistory),
    };
    persistState({ telemetryBuffer: next.telemetryBuffer, alertRules: state.alertRules, alerts: next.alerts });
    return next;
  }),
  clearTelemetryBuffer: () => set({ telemetryBuffer: [], aggregations: {} }),
  updateDeviceStatus: (deviceId, status) => set((s) => {
    const d = s.devices[deviceId]; return d ? { devices: { ...s.devices, [deviceId]: { ...d, status } } } : s;
  }),
  markDeviceOffline: (deviceId) => get().updateDeviceStatus(deviceId, "offline"),
  refreshDeviceStatuses: (now = Date.now()) => set((s) => {
    let changed = false; const devices = { ...s.devices };
    for (const [id, d] of Object.entries(s.devices)) {
      const status = now - d.lastSeen <= s.offlineTimeoutMs ? "online" : "offline";
      if (d.status !== status) { devices[id] = { ...d, status }; changed = true; }
    }
    return changed ? { devices } : s;
  }),
  computeAggregations: () => set((s) => {
    const aggregations: Record<number, TimeWindowMetrics> = {};
    for (const windowMs of WINDOWS) aggregations[windowMs] = aggregateByTimeWindow(s.telemetryBuffer, windowMs);
    return { aggregations };
  }),
  selectTimeWindow: (v) => set({ selectedTimeWindow: v }),
  getCurrentAggregation: () => { const s = get(); return s.aggregations[s.selectedTimeWindow] ?? null; },
  getAggregationByWindow: (v) => get().aggregations[v] ?? null,
  addAlertRule: (rule) => set((s) => {
    const alertRules = [...s.alertRules, rule]; persistState({ telemetryBuffer: s.telemetryBuffer, alertRules, alerts: s.alerts }); return { alertRules };
  }),
  deleteAlertRule: (id) => set((s) => {
    const alertRules = s.alertRules.filter((r) => r.id !== id); persistState({ telemetryBuffer: s.telemetryBuffer, alertRules, alerts: s.alerts }); return { alertRules };
  }),
  acknowledgeAlert: (id, userId) => set((s) => {
    const alerts = s.alerts.map((a) => a.id === id ? ackAlert(a, userId) : a); persistState({ telemetryBuffer: s.telemetryBuffer, alertRules: s.alertRules, alerts }); return { alerts };
  }),
  silenceAlertRule: (id, durationMs) => set((s) => {
    const alertRules = s.alertRules.map((r) => r.id === id ? silRule(r, durationMs) : r); persistState({ telemetryBuffer: s.telemetryBuffer, alertRules, alerts: s.alerts }); return { alertRules };
  }),
  clearAlerts: () => set((s) => { persistState({ telemetryBuffer: s.telemetryBuffer, alertRules: s.alertRules, alerts: [] }); return { alerts: [] }; }),
  getUnacknowledgedAlertCount: () => countUnacknowledgedAlerts(get().alerts),
  getAlertsByRule: (id) => get().alerts.filter((a) => a.ruleId === id),
  getActivAlerts: () => get().alerts.filter((a) => !a.acknowledged && a.timestamp > Date.now() - 86_400_000),
}));

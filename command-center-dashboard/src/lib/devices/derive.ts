import type { DeviceState, TelemetryMessage } from '@/lib/types';
import { computeDeviceStatus } from '@/lib/devices/monitor';
import type { RollupStore } from '@/lib/history/rollups';

export const DEVICE_STATS_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * Rebuilds per-device state from the latest telemetry in one pass.
 * Status, FPS, latency and location come from the latest message per device.
 * Detection count and average confidence cover the trailing 24 hours and come
 * from rollups when provided (they survive reloads), otherwise from the buffer.
 */
export function deriveDeviceStates(
  telemetry: TelemetryMessage[],
  now: number,
  timeoutMs: number,
  rollups?: RollupStore,
): Record<string, DeviceState> {
  const latest = new Map<string, TelemetryMessage>();
  for (const message of telemetry) {
    const current = latest.get(message.deviceId);
    if (!current || message.timestamp >= current.timestamp) latest.set(message.deviceId, message);
  }

  const statsCutoff = now - DEVICE_STATS_WINDOW_MS;
  const bufferStats = new Map<string, { count: number; confidenceSum: number }>();
  if (!rollups) {
    for (const message of telemetry) {
      if (message.timestamp < statsCutoff) continue;
      const entry = bufferStats.get(message.deviceId) ?? { count: 0, confidenceSum: 0 };
      for (const detection of message.detections) {
        entry.count += 1;
        entry.confidenceSum += detection.confidence;
      }
      bufferStats.set(message.deviceId, entry);
    }
  }

  const devices: Record<string, DeviceState> = {};
  for (const [deviceId, message] of latest) {
    let count: number;
    let confidenceSum: number;
    if (rollups) {
      const totals = rollups.totals(statsCutoff, now, deviceId);
      count = totals.detections;
      confidenceSum = totals.confidenceSum;
    } else {
      const entry = bufferStats.get(deviceId);
      count = entry?.count ?? 0;
      confidenceSum = entry?.confidenceSum ?? 0;
    }
    devices[deviceId] = {
      deviceId,
      status: computeDeviceStatus(message.timestamp, now, timeoutMs),
      lastSeen: message.timestamp,
      fps: message.metrics.fps,
      latencyMs: message.metrics.latencyMs,
      location: message.location,
      detections: message.detections,
      detectionCount: count || message.detections.length,
      avgConfidence: count ? confidenceSum / count : 0,
      locationSource: message.locationSource,
      fpsSource: message.fpsSource,
    };
  }
  return devices;
}

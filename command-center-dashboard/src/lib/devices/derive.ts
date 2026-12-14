import type { DeviceState, TelemetryMessage } from '@/lib/types';
import { computeDeviceStatus } from '@/lib/devices/monitor';

export const DEVICE_STATS_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * Rebuilds per-device state from a stored telemetry buffer in a single pass.
 * The latest message per device supplies status, FPS, latency and location;
 * detection count and average confidence cover the trailing 24 hours.
 * Runs in O(n) so restoring a full 10k-message buffer stays fast.
 */
export function deriveDeviceStates(
  telemetry: TelemetryMessage[],
  now: number,
  timeoutMs: number,
): Record<string, DeviceState> {
  const latest = new Map<string, TelemetryMessage>();
  const stats = new Map<string, { count: number; confidenceSum: number }>();
  const statsCutoff = now - DEVICE_STATS_WINDOW_MS;

  for (const message of telemetry) {
    const current = latest.get(message.deviceId);
    if (!current || message.timestamp >= current.timestamp) {
      latest.set(message.deviceId, message);
    }
    if (message.timestamp >= statsCutoff) {
      const entry = stats.get(message.deviceId) ?? { count: 0, confidenceSum: 0 };
      for (const detection of message.detections) {
        entry.count += 1;
        entry.confidenceSum += detection.confidence;
      }
      stats.set(message.deviceId, entry);
    }
  }

  const devices: Record<string, DeviceState> = {};
  for (const [deviceId, message] of latest) {
    const entry = stats.get(deviceId);
    const count = entry?.count ?? 0;
    devices[deviceId] = {
      deviceId,
      status: computeDeviceStatus(message.timestamp, now, timeoutMs),
      lastSeen: message.timestamp,
      fps: message.metrics.fps,
      latencyMs: message.metrics.latencyMs,
      location: message.location,
      detections: message.detections,
      detectionCount: count || message.detections.length,
      avgConfidence: count ? entry!.confidenceSum / count : 0,
      locationSource: message.locationSource,
      fpsSource: message.fpsSource,
    };
  }
  return devices;
}

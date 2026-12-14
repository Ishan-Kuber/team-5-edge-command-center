import type { DeviceState } from '@/lib/types';

/**
 * Single source of truth for device-status thresholds.
 * Requirement 6.2: a device is offline when (now - lastSeen) > timeout.
 * Requirement 6.5: FPS warning when fps < minimum threshold.
 */
export const DEFAULT_OFFLINE_TIMEOUT_MS = 15_000;
export const MIN_OFFLINE_TIMEOUT_MS = 5_000;
export const MAX_OFFLINE_TIMEOUT_MS = 300_000;
export const DEFAULT_MIN_FPS = 10;

export function computeDeviceStatus(
  lastSeen: number,
  currentTime: number,
  timeoutMs: number = DEFAULT_OFFLINE_TIMEOUT_MS,
): 'online' | 'offline' {
  return currentTime - lastSeen > timeoutMs ? 'offline' : 'online';
}

export function shouldWarnFps(
  fps: number,
  minThreshold: number = DEFAULT_MIN_FPS,
): boolean {
  return fps < minThreshold;
}

export function countByStatus(
  devices: Pick<DeviceState, 'status'>[],
): { online: number; offline: number } {
  return devices.reduce(
    (acc, device) => {
      if (device.status === 'online') acc.online += 1;
      else acc.offline += 1;
      return acc;
    },
    { online: 0, offline: 0 },
  );
}

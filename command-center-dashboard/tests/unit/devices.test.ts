import { describe, expect, it } from "vitest";
import { computeDeviceStatus, countByStatus, DEFAULT_MIN_FPS, shouldWarnFps } from "@/lib/devices/monitor";
import { deriveDeviceStates } from "@/lib/devices/derive";
import type { TelemetryMessage } from "@/lib/types";

// Property 12: offline iff (now - lastSeen) > timeout.
describe("computeDeviceStatus", () => {
  it("is online at exactly the timeout and offline one millisecond later", () => {
    expect(computeDeviceStatus(0, 15_000, 15_000)).toBe("online");
    expect(computeDeviceStatus(0, 15_001, 15_000)).toBe("offline");
  });
});

// Property 13: warn iff fps < threshold.
describe("shouldWarnFps", () => {
  it("warns strictly below the threshold", () => {
    expect(shouldWarnFps(DEFAULT_MIN_FPS - 0.1)).toBe(true);
    expect(shouldWarnFps(DEFAULT_MIN_FPS)).toBe(false);
  });
});

// Property 14: online + offline == total.
describe("countByStatus", () => {
  it("sums to the number of devices", () => {
    const devices = [{ status: "online" as const }, { status: "offline" as const }, { status: "online" as const }];
    const counts = countByStatus(devices);
    expect(counts.online + counts.offline).toBe(devices.length);
    expect(counts).toEqual({ online: 2, offline: 1 });
  });
});

const message = (deviceId: string, timestamp: number, confidences: number[], fps = 12): TelemetryMessage => ({
  deviceId,
  timestamp,
  location: { lat: 18.5, lng: 73.8 },
  detections: confidences.map((c) => ({ classLabel: "healthy_crop", confidence: c, boundingBox: { x: 0, y: 0, width: 1, height: 1 } })),
  metrics: { fps, latencyMs: 40, status: "online" },
});

describe("deriveDeviceStates", () => {
  const NOW = 10_000_000;

  it("uses the latest message per device and computes 24h stats", () => {
    const telemetry = [
      message("edge-a", NOW - 60_000, [0.5, 0.7], 8),
      message("edge-a", NOW - 1_000, [0.9], 15),
      message("edge-b", NOW - 2_000, [0.3]),
    ];
    const devices = deriveDeviceStates(telemetry, NOW, 15_000);
    expect(devices["edge-a"]).toMatchObject({ fps: 15, lastSeen: NOW - 1_000, detectionCount: 3, status: "online" });
    expect(devices["edge-a"].avgConfidence).toBeCloseTo((0.5 + 0.7 + 0.9) / 3);
    expect(devices["edge-b"].detectionCount).toBe(1);
  });

  it("marks silent devices offline", () => {
    const devices = deriveDeviceStates([message("edge-a", NOW - 60_000, [0.5])], NOW, 15_000);
    expect(devices["edge-a"].status).toBe("offline");
  });

  it("excludes detections older than 24 hours from device stats", () => {
    const day = 24 * 60 * 60 * 1000;
    const telemetry = [message("edge-a", NOW - day - 1000, [0.1, 0.1]), message("edge-a", NOW - 500, [0.8])];
    expect(deriveDeviceStates(telemetry, NOW, 15_000)["edge-a"].detectionCount).toBe(1);
  });
});

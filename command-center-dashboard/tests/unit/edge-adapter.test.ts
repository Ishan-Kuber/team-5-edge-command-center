import { describe, expect, it } from "vitest";
import { adaptEdgePayload, normalizeTelemetry } from "@/lib/telemetry/edge-adapter";

// Current Team 5B payload (parallel arrays, no device_id or location yet).
const legacyPayload = {
  frame_id: "frame_ships_c3_004",
  timestamp: "2026-12-14T09:15:02.123+00:00",
  domain: "ships",
  model_name: "ships_yolo26n",
  latency_ms: 40,
  bounding_boxes: [[0.1, 0.2, 0.5, 0.8], [0.0, 0.0, 0.2, 0.2]],
  class_labels: ["passenger_ship", "cargo_ship"],
  global_class_ids: [3, 2],
  confidence_scores: [0.89, 1.4],
  pseudo_box_flags: [false, true],
};

describe("adaptEdgePayload", () => {
  it("maps parallel arrays to detections with x/y/width/height", () => {
    const message = adaptEdgePayload(legacyPayload)!;
    expect(message.detections).toHaveLength(2);
    expect(message.detections[0].boundingBox).toEqual({ x: 0.1, y: 0.2, width: 0.4, height: 0.6 });
    expect(message.detections[0]).toMatchObject({ classLabel: "passenger_ship", globalClassId: 3, pseudoBox: false });
    expect(message.detections[1].pseudoBox).toBe(true);
  });

  it("clamps confidence into 0..1", () => {
    const message = adaptEdgePayload(legacyPayload)!;
    expect(message.detections[1].confidence).toBe(1);
  });

  it("groups by domain when device_id is absent", () => {
    expect(adaptEdgePayload(legacyPayload)!.deviceId).toBe("edge-ships");
  });

  it("uses device_id when provided", () => {
    expect(adaptEdgePayload({ ...legacyPayload, device_id: "edge-ships-01" })!.deviceId).toBe("edge-ships-01");
  });

  it("flags estimated FPS and illustrative location when upstream omits them", () => {
    const message = adaptEdgePayload(legacyPayload)!;
    expect(message.fpsSource).toBe("estimated_from_latency");
    expect(message.locationSource).toBe("illustrative");
    expect(message.metrics.fps).toBeCloseTo(25, 0);
  });

  it("prefers reported fps and location when present", () => {
    const message = adaptEdgePayload({ ...legacyPayload, fps: 4.8, location: { lat: 18.9, lng: 72.95 } })!;
    expect(message.metrics.fps).toBe(4.8);
    expect(message.fpsSource).toBe("reported");
    expect(message.locationSource).toBe("reported");
  });

  it("skips malformed boxes and keeps the rest", () => {
    const message = adaptEdgePayload({ ...legacyPayload, bounding_boxes: [[0, 0, 1], [0.1, 0.1, 0.3, 0.3]] })!;
    expect(message.detections).toHaveLength(1);
  });

  it("rejects payloads without bounding_boxes", () => {
    expect(adaptEdgePayload({ foo: 1 })).toBeNull();
  });

  it("accepts zero-detection frames", () => {
    const message = adaptEdgePayload({ ...legacyPayload, bounding_boxes: [], class_labels: [], global_class_ids: [], confidence_scores: [], pseudo_box_flags: [] })!;
    expect(message.detections).toEqual([]);
  });

  it("normalizeTelemetry passes native messages through unchanged", () => {
    const native = {
      deviceId: "d", timestamp: 1, location: { lat: 0, lng: 0 }, detections: [],
      metrics: { fps: 1, latencyMs: 1, status: "online" },
    };
    expect(normalizeTelemetry(native)).toBe(native);
  });
});

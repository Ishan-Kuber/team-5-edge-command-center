import { describe, expect, it } from "vitest";
import {
  aggregateByTimeWindow,
  computeHistogram,
  TIME_WINDOWS,
} from "@/lib/aggregation/time-window";

const det = (confidence: number) => ({
  classLabel: "dead_crop",
  confidence,
  boundingBox: { x: 0, y: 0, width: 1, height: 1 },
});
const msg = (timestamp: number, confidences: number[], deviceId = "d1") => ({
  deviceId,
  timestamp,
  detections: confidences.map(det),
});

const NOW = 1_000_000_000;

describe("aggregateByTimeWindow", () => {
  // Property 7: only detections in [now - W, now] are counted.
  it("counts only in-window detections", () => {
    const messages = [
      msg(NOW - 120_000, [0.9, 0.8]), // outside 1m
      msg(NOW - 30_000, [0.5]), // inside 1m
      msg(NOW - 1_000, [0.7, 0.6]), // inside 1m
      msg(NOW + 5_000, [0.4]), // future: excluded
    ];
    const metrics = aggregateByTimeWindow(messages, TIME_WINDOWS.ONE_MINUTE, NOW);
    expect(metrics.detectionCount).toBe(3);
  });

  // Property 9: rate = D / W seconds.
  it("computes detection rate as count divided by window seconds", () => {
    const messages = [msg(NOW - 1000, [0.5, 0.5, 0.5, 0.5, 0.5, 0.5])];
    const metrics = aggregateByTimeWindow(messages, TIME_WINDOWS.FIVE_MINUTES, NOW);
    expect(metrics.detectionRate).toBeCloseTo(6 / 300, 10);
  });

  // Property 8: histogram buckets sum to the total number of detections.
  it("histogram buckets sum to the total detection count", () => {
    const confidences = [0, 0.05, 0.1, 0.55, 0.99, 1, 0.3, 0.3];
    const messages = [msg(NOW - 1000, confidences)];
    const metrics = aggregateByTimeWindow(messages, TIME_WINDOWS.ONE_MINUTE, NOW);
    const total = metrics.confidenceDistribution.reduce((a, b) => a + b, 0);
    expect(total).toBe(confidences.length);
  });

  it("reports the lowest confidence in the window", () => {
    const messages = [msg(NOW - 1000, [0.92, 0.31, 0.7])];
    const metrics = aggregateByTimeWindow(messages, TIME_WINDOWS.ONE_MINUTE, NOW);
    expect(metrics.confidenceMin).toBeCloseTo(0.31);
    expect(metrics.avgConfidence).toBeCloseTo((0.92 + 0.31 + 0.7) / 3);
  });

  it("returns zeros for an empty window", () => {
    const metrics = aggregateByTimeWindow([], TIME_WINDOWS.ONE_MINUTE, NOW);
    expect(metrics.detectionCount).toBe(0);
    expect(metrics.avgConfidence).toBe(0);
    expect(metrics.confidenceMin).toBe(0);
  });
});

describe("computeHistogram", () => {
  it("places 1.0 in the last bucket and 0.0 in the first", () => {
    const buckets = computeHistogram([0, 1, 0.1, 0.99], 10);
    expect(buckets[0]).toBe(1);
    expect(buckets[1]).toBe(1);
    expect(buckets[9]).toBe(2);
  });
});

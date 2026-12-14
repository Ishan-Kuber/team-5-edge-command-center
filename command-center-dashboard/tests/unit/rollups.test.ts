import { describe, expect, it } from "vitest";
import {
  COARSE_SPAN_MS,
  FINE_RETENTION_MS,
  FINE_SPAN_MS,
  RollupStore,
  ROLLUP_RETENTION_MS,
} from "@/lib/history/rollups";
import type { TelemetryMessage } from "@/lib/types";

const msg = (deviceId: string, timestamp: number, detections: Array<[string, number]>): TelemetryMessage => ({
  deviceId,
  timestamp,
  location: { lat: 18.5, lng: 73.8 },
  detections: detections.map(([classLabel, confidence]) => ({
    classLabel, confidence, boundingBox: { x: 0, y: 0, width: 1, height: 1 },
  })),
  metrics: { fps: 12, latencyMs: 40, status: "online" },
});

const NOW = Date.UTC(2026, 11, 15, 12, 0, 0);

describe("RollupStore", () => {
  it("keeps one-minute buckets per device and sums them", () => {
    const store = new RollupStore();
    store.record(msg("a", NOW, [["dead_crop", 0.9], ["healthy_crop", 0.4]]));
    store.record(msg("a", NOW + 10_000, [["dead_crop", 0.5]]));
    store.record(msg("b", NOW + 5_000, [["short", 0.2]]));

    const totalsA = store.totals(NOW - FINE_SPAN_MS, NOW + FINE_SPAN_MS, "a");
    expect(totalsA.messages).toBe(2);
    expect(totalsA.detections).toBe(3);
    expect(totalsA.confidenceSum).toBeCloseTo(0.9 + 0.4 + 0.5);
    expect(totalsA.classCounts).toEqual({ dead_crop: 2, healthy_crop: 1 });
    expect(store.totals(NOW - FINE_SPAN_MS, NOW + FINE_SPAN_MS).detections).toBe(4);
  });

  // Property 8 applied to rollups: histogram buckets sum to the detection count.
  it("keeps confidence histogram totals equal to detection count", () => {
    const store = new RollupStore();
    store.record(msg("a", NOW, [["x", 0], ["x", 0.55], ["x", 1], ["x", 0.99]]));
    const totals = store.totals(NOW - 1000, NOW + 1000);
    expect(totals.histogram.reduce((a, b) => a + b, 0)).toBe(totals.detections);
    expect(totals.histogram[0]).toBe(1);
    expect(totals.histogram[9]).toBe(2);
  });

  // Requirement 7.5: per-device history returns only that device.
  it("filters trends by device and returns all devices when no filter is given", () => {
    const store = new RollupStore();
    store.record(msg("a", NOW - 30 * 60_000, [["x", 0.5]]));
    store.record(msg("b", NOW - 30 * 60_000, [["x", 0.5], ["x", 0.5]]));
    const onlyA = store.trend(NOW, 60 * 60_000, 6, "a").reduce((s, p) => s + p.detections, 0);
    const all = store.trend(NOW, 60 * 60_000, 6).reduce((s, p) => s + p.detections, 0);
    expect(onlyA).toBe(1);
    expect(all).toBe(3);
  });

  it("returns null average confidence for empty buckets", () => {
    const store = new RollupStore();
    const points = store.trend(NOW, 60 * 60_000, 6);
    expect(points.every((p) => p.avgConfidence === null)).toBe(true);
  });

  it("coarsens buckets older than the fine retention window", () => {
    const store = new RollupStore();
    const old = NOW - FINE_RETENTION_MS - 3 * 60 * 60_000;
    store.record(msg("a", old, [["x", 0.5]]));
    store.maintain(NOW);
    const entries = store.toArray();
    expect(entries).toHaveLength(1);
    expect(entries[0].span).toBe(COARSE_SPAN_MS);
    expect(entries[0].start % COARSE_SPAN_MS).toBe(0);
    expect(store.totals(old - 1, NOW).detections).toBe(1);
  });

  it("drops buckets beyond the seven-day retention", () => {
    const store = new RollupStore();
    store.record(msg("a", NOW - ROLLUP_RETENTION_MS - 2 * 60 * 60_000, [["x", 0.5]]));
    store.record(msg("a", NOW, [["x", 0.5]]));
    store.maintain(NOW);
    expect(store.totals(0, NOW).detections).toBe(1);
  });

  it("survives a serialise and restore round trip", () => {
    const store = new RollupStore();
    store.record(msg("a", NOW, [["dead_crop", 0.8]]));
    const restored = RollupStore.fromArray(JSON.parse(JSON.stringify(store.toArray())), NOW);
    expect(restored.totals(NOW - 1000, NOW + 1000).classCounts).toEqual({ dead_crop: 1 });
  });

  it("rejects malformed saved entries", () => {
    const restored = RollupStore.fromArray([{ nope: true }, null, "x"], NOW);
    expect(restored.size).toBe(0);
  });

  it("bumps version on every change", () => {
    const store = new RollupStore();
    const before = store.version;
    store.record(msg("a", NOW, []));
    expect(store.version).toBeGreaterThan(before);
  });
});

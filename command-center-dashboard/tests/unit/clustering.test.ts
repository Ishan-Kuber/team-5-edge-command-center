import { describe, expect, it } from "vitest";
import { clusterDetections, haversineDistance } from "@/lib/map/clustering";

describe("haversineDistance", () => {
  it("is zero for identical points", () => {
    expect(haversineDistance({ lat: 18.5, lng: 73.8 }, { lat: 18.5, lng: 73.8 })).toBe(0);
  });

  it("is about 111 km per degree of latitude", () => {
    const km = haversineDistance({ lat: 0, lng: 0 }, { lat: 1, lng: 0 });
    expect(km).toBeGreaterThan(110.5);
    expect(km).toBeLessThan(111.5);
  });
});

// Property 4: nearby detections form one cluster whose count equals its members.
describe("clusterDetections", () => {
  const pune = { lat: 18.5204, lng: 73.8567 };
  const mumbai = { lat: 18.9489, lng: 72.95 };
  const point = (base: { lat: number; lng: number }, dLat: number, confidence: number, deviceId: string) => ({
    lat: base.lat + dLat, lng: base.lng, confidence, deviceId,
  });

  it("groups nearby points and keeps far points separate", () => {
    const clusters = clusterDetections(
      [
        point(pune, 0, 0.9, "edge-a"),
        point(pune, 0.01, 0.8, "edge-b"),
        point(pune, 0.02, 0.7, "edge-a"),
        point(mumbai, 0, 0.6, "edge-c"),
      ],
      5,
    );
    expect(clusters).toHaveLength(2);
    const sizes = clusters.map((c) => c.detectionCount).sort();
    expect(sizes).toEqual([1, 3]);
  });

  it("reports top confidences, contributing devices and radius", () => {
    const [cluster] = clusterDetections(
      [point(pune, 0, 0.2, "edge-a"), point(pune, 0.001, 0.95, "edge-b"), point(pune, 0.002, 0.5, "edge-a")],
      1,
    );
    expect(cluster.topConfidences).toEqual([0.95, 0.5, 0.2]);
    expect(cluster.deviceIds.sort()).toEqual(["edge-a", "edge-b"]);
    expect(cluster.radius).toBe(1);
  });

  it("returns no clusters for no detections", () => {
    expect(clusterDetections([], 5)).toEqual([]);
  });
});

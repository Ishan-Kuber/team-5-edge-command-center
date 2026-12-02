import type { TelemetryMessage } from "@/lib/types";

interface AnchorPoint {
  id: string;
  name: string;
  anchorLat: number;
  anchorLng: number;
  radiusLat: number;
  radiusLng: number;
  speed: number;
  phaseOffset: number;
  baseFps: number;
  baseLatencyMs: number;
}

const PUNE_FLEET_ANCHORS: AnchorPoint[] = [
  {
    id: "DEMO-CAM-01 (Pune-Shivajinagar)",
    name: "Shivajinagar Junction",
    anchorLat: 18.5314,
    anchorLng: 73.8446,
    radiusLat: 0.0012,
    radiusLng: 0.0015,
    speed: 0.08,
    phaseOffset: 0,
    baseFps: 28,
    baseLatencyMs: 38,
  },
  {
    id: "DEMO-CAM-02 (Pune-Kothrud)",
    name: "Kothrud Paud Road",
    anchorLat: 18.5074,
    anchorLng: 73.8077,
    radiusLat: 0.0010,
    radiusLng: 0.0012,
    speed: 0.06,
    phaseOffset: 1.2,
    baseFps: 24,
    baseLatencyMs: 45,
  },
  {
    id: "DEMO-CAM-03 (Pune-VimanNagar)",
    name: "Viman Nagar Airport Corridor",
    anchorLat: 18.5679,
    anchorLng: 73.9143,
    radiusLat: 0.0015,
    radiusLng: 0.0018,
    speed: 0.09,
    phaseOffset: 2.4,
    baseFps: 29,
    baseLatencyMs: 32,
  },
  {
    id: "DEMO-CAM-04 (Pune-Hinjawadi)",
    name: "Hinjawadi IT Park Phase 1",
    anchorLat: 18.5912,
    anchorLng: 73.7389,
    radiusLat: 0.0014,
    radiusLng: 0.0014,
    speed: 0.07,
    phaseOffset: 3.6,
    baseFps: 18, // occasional low-FPS demo device
    baseLatencyMs: 95,
  },
  {
    id: "DEMO-CAM-05 (Pune-Swargate)",
    name: "Swargate Transit Hub",
    anchorLat: 18.5018,
    anchorLng: 73.8636,
    radiusLat: 0.0011,
    radiusLng: 0.0013,
    speed: 0.05,
    phaseOffset: 4.8,
    baseFps: 26,
    baseLatencyMs: 42,
  },
];

const DETECTION_CLASSES = ["Person", "Vehicle", "Bicycle", "Motorcycle", "Crowd"];

let simulationStep = 0;

/**
 * Generates bounded, deterministic, smooth Pune telemetry updates
 * for all simulated fleet cameras.
 */
export function generatePuneDemoBatch(): TelemetryMessage[] {
  simulationStep += 1;
  const now = Date.now();

  return PUNE_FLEET_ANCHORS.map((anchor, index) => {
    const t = simulationStep * anchor.speed + anchor.phaseOffset;

    // Smooth deterministic path within bounded radius (Lissajous / ellipse curve)
    const latDelta = Math.sin(t) * anchor.radiusLat;
    const lngDelta = Math.cos(t * 0.8) * anchor.radiusLng;

    const lat = Number((anchor.anchorLat + latDelta).toFixed(5));
    const lng = Number((anchor.anchorLng + lngDelta).toFixed(5));

    // Dynamic detections (1 to 4 detections per device)
    const detectionCount = 1 + ((simulationStep + index) % 3);
    const detections = Array.from({ length: detectionCount }, (_, dIdx) => {
      const classLabel = DETECTION_CLASSES[(simulationStep + index + dIdx) % DETECTION_CLASSES.length];
      const confidence = Number((0.82 + (((simulationStep * 7 + index * 13 + dIdx * 19) % 17) / 100)).toFixed(2));
      const x = 50 + ((dIdx * 90 + simulationStep * 5) % 400);
      const y = 60 + ((dIdx * 70 + simulationStep * 3) % 250);
      const width = 80 + (dIdx * 15);
      const height = 120 + (dIdx * 20);

      return {
        classLabel,
        confidence,
        boundingBox: { x, y, width, height },
      };
    });

    // Occasional low-FPS or minor latency fluctuations
    const fpsFluctuation = Math.sin(simulationStep * 0.2 + index) * 3;
    const fps = Math.max(12, Number((anchor.baseFps + fpsFluctuation).toFixed(1)));
    const latencyMs = Math.max(20, Math.round(anchor.baseLatencyMs + Math.cos(simulationStep * 0.3) * 10));

    return {
      deviceId: anchor.id,
      timestamp: now,
      location: { lat, lng },
      detections,
      metrics: {
        fps,
        latencyMs,
        status: "online",
      },
    };
  });
}


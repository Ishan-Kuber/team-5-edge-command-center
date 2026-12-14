import type { TelemetryMessage } from "@/lib/types";

/** The fields aggregation needs from a stored telemetry message. */
export type WindowMessage = Pick<TelemetryMessage, "timestamp" | "deviceId" | "detections">;

export interface TimeWindowMetrics {
  windowMs: number;
  detectionCount: number;
  detectionRate: number;
  confidenceDistribution: number[];
  avgConfidence: number;
  confidenceMin: number;
  confidenceMax: number;
  topConfidences: number[];
  /** Detections per class label within the window (drives class-count rules). */
  classCounts: Record<string, number>;
  timestamp: number;
}

export function aggregateByTimeWindow(
  messages: WindowMessage[],
  windowMs: number,
  currentTime: number = Date.now(),
): TimeWindowMetrics {
  const windowStart = currentTime - windowMs;
  // Property 7: count only detections with timestamps in [currentTime - W, currentTime].
  const inWindow = messages.filter((m) => m.timestamp >= windowStart && m.timestamp <= currentTime);
  const allDetections = inWindow.flatMap((m) => m.detections);

  const detectionCount = allDetections.length;
  const windowSeconds = windowMs / 1000;
  const detectionRate = detectionCount / windowSeconds;

  const confidences = allDetections.map((d) => d.confidence);
  const avgConfidence =
    confidences.length > 0
      ? confidences.reduce((a, b) => a + b, 0) / confidences.length
      : 0;

  const confidenceMin = confidences.length > 0 ? Math.min(...confidences) : 0;
  const confidenceMax = confidences.length > 0 ? Math.max(...confidences) : 0;
  const topConfidences = confidences.sort((a, b) => b - a).slice(0, 5);
  const histogram = computeHistogram(confidences, 10);
  const classCounts: Record<string, number> = {};
  for (const detection of allDetections) {
    classCounts[detection.classLabel] = (classCounts[detection.classLabel] ?? 0) + 1;
  }

  return {
    windowMs,
    detectionCount,
    detectionRate,
    confidenceDistribution: histogram,
    avgConfidence,
    confidenceMin,
    confidenceMax,
    topConfidences,
    classCounts,
    timestamp: currentTime,
  };
}

export function computeHistogram(
  values: number[],
  bucketCount: number = 10,
): number[] {
  const buckets = new Array(bucketCount).fill(0);
  for (const value of values) {
    const clamped = Math.max(0, Math.min(1, value));
    const bucketIndex = Math.min(
      Math.floor(clamped * bucketCount),
      bucketCount - 1,
    );
    buckets[bucketIndex]++;
  }
  return buckets;
}

export const TIME_WINDOWS = {
  ONE_MINUTE: 60 * 1000,
  FIVE_MINUTES: 5 * 60 * 1000,
  FIFTEEN_MINUTES: 15 * 60 * 1000,
  ONE_HOUR: 60 * 60 * 1000,
  TWENTY_FOUR_HOURS: 24 * 60 * 60 * 1000,
} as const;

export function metricsFromTotals(
  totals: {
    detections: number;
    confidenceSum: number;
    histogram: number[];
    classCounts: Record<string, number>;
  },
  windowMs: number,
  currentTime: number = Date.now(),
): TimeWindowMetrics {
  const detectionCount = totals.detections;
  // Rollups keep histogram buckets, not raw values, so the lowest confidence
  // is reported as the lower bound of the lowest populated bucket.
  const lowestBucket = totals.histogram.findIndex((count) => count > 0);
  return {
    windowMs,
    detectionCount,
    detectionRate: detectionCount / (windowMs / 1000),
    confidenceDistribution: [...totals.histogram],
    avgConfidence: detectionCount > 0 ? totals.confidenceSum / detectionCount : 0,
    confidenceMin: lowestBucket >= 0 ? lowestBucket / totals.histogram.length : 0,
    confidenceMax: 0,
    topConfidences: [],
    classCounts: { ...totals.classCounts },
    timestamp: currentTime,
  };
}

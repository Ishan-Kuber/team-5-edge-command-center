import { useMemo } from "react";
import { useNow } from "@/hooks/useNow";
import { useDashboardStore } from "../lib/store/dashboardStore";

export function useDetectionTrend() {
  const buffer = useDashboardStore((s) => s.telemetryBuffer);
  const selectedWindow = useDashboardStore((s) => s.selectedTimeWindow);
  const now = useNow();

  return useMemo(() => {
    if (!buffer.length) return [];
    const windowStart = now - selectedWindow;
    const filtered = buffer.filter((m) => m.timestamp >= windowStart);
    if (!filtered.length) return [];

    const bucketCount = 12;
    const bucketSize = selectedWindow / bucketCount;
    const buckets: Array<{ timestamp: number; detectionCount: number }> = [];

    for (let i = 0; i < bucketCount; i++) {
      buckets.push({
        timestamp: windowStart + i * bucketSize + bucketSize / 2,
        detectionCount: 0,
      });
    }

    for (const msg of filtered) {
      const bucketIdx = Math.min(
        Math.floor((msg.timestamp - windowStart) / bucketSize),
        bucketCount - 1,
      );
      buckets[bucketIdx].detectionCount += msg.detections.length;
    }

    return buckets;
  }, [buffer, selectedWindow, now]);
}

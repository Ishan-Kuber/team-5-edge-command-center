"use client";

import { useNow } from "@/hooks/useNow";
import { useMemo } from "react";
import { useDashboardStore } from "@/lib/store/dashboardStore";

const LABELS = Array.from({ length: 10 }, (_, i) => `${(i / 10).toFixed(1)}–${((i + 1) / 10).toFixed(1)}`);

// Plain-CSS bars instead of Recharts (see DetectionChart for why).
export default function ConfidenceHistogram() {
  const buffer = useDashboardStore((s) => s.telemetryBuffer);
  const windowMs = useDashboardStore((s) => s.selectedTimeWindow);
  const now = useNow();

  const counts = useMemo(() => {
    const start = now - windowMs;
    const values = new Array(10).fill(0);
    for (const message of buffer) {
      if (message.timestamp < start) continue;
      for (const detection of message.detections) {
        const clamped = Math.min(1, Math.max(0, detection.confidence));
        values[Math.min(9, Math.floor(clamped * 10))]++;
      }
    }
    return values as number[];
  }, [buffer, windowMs, now]);

  const maxCount = Math.max(1, ...counts);

  return (
    <div className="flex h-56 w-full flex-col">
      <div className="flex flex-1 items-end gap-1 border-b border-l border-border px-2 pb-1 pt-4">
        {counts.map((count, i) => (
          <div
            key={LABELS[i]}
            className="flex h-full flex-1 flex-col justify-end"
            title={`Confidence ${LABELS[i]} · ${count} detections`}
          >
            <div
              className="w-full rounded-t"
              style={{
                height: `${(count / maxCount) * 100}%`,
                background: "var(--chart-2)",
                minHeight: count > 0 ? "2px" : "0px",
              }}
            />
          </div>
        ))}
      </div>
      <div className="flex justify-between px-2 pt-1 text-[9px] text-muted-foreground">
        <span>0.0</span>
        <span>confidence</span>
        <span>1.0</span>
      </div>
    </div>
  );
}

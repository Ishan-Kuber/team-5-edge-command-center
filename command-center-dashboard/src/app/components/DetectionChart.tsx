"use client";

import { useDetectionTrend } from "@/hooks/useAggregationEngine";
import { useDashboardStore } from "@/lib/store/dashboardStore";

// Plain-CSS bars instead of Recharts: Recharts' axis tick reporting re-renders the chart
// in a loop under live telemetry ("Maximum update depth exceeded").
export default function DetectionChart() {
  const data = useDetectionTrend();
  const selectedWindow = useDashboardStore((state) => state.selectedTimeWindow);

  if (data.length === 0) {
    return (
      <div className="grid h-72 place-items-center rounded-xl border border-dashed border-border bg-muted px-4 text-center text-sm text-muted-foreground">
        Waiting for telemetry
      </div>
    );
  }

  const maxCount = Math.max(1, ...data.map((point) => point.detectionCount));
  const bucketMs = selectedWindow / 12;

  return (
    <div className="flex h-72 w-full flex-col">
      <div className="flex flex-1 items-end gap-1 border-b border-l border-border px-2 pb-1 pt-4">
        {data.map((point) => {
          const start = point.timestamp - bucketMs / 2;
          return (
            <div
              key={point.timestamp}
              className="flex h-full flex-1 flex-col justify-end"
              title={`${new Date(start).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} · ${point.detectionCount} detections`}
            >
              <div
                className="w-full rounded-t"
                style={{
                  height: `${(point.detectionCount / maxCount) * 100}%`,
                  background: "var(--chart-1)",
                  minHeight: point.detectionCount > 0 ? "2px" : "0px",
                }}
              />
            </div>
          );
        })}
      </div>
      <div className="flex justify-between px-2 pt-1 text-[10px] text-muted-foreground">
        <span>{new Date(data[0].timestamp - bucketMs / 2).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
        <span>max {maxCount}</span>
        <span>{new Date(data[data.length - 1].timestamp + bucketMs / 2).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
      </div>
    </div>
  );
}

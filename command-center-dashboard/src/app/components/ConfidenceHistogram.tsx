"use client";

import { useNow } from "@/hooks/useNow";
import { useMemo } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useDashboardStore } from "@/lib/store/dashboardStore";

export default function ConfidenceHistogram() {
  const buffer = useDashboardStore((s) => s.telemetryBuffer);
  const windowMs = useDashboardStore((s) => s.selectedTimeWindow);
  const now = useNow();
  const buckets = useMemo(() => {
    const start = now - windowMs;
    const values = new Array(10).fill(0);
    for (const message of buffer) if (message.timestamp >= start) {
      for (const detection of message.detections) {
        const index = Math.min(9, Math.max(0, Math.floor(Math.min(1, Math.max(0, detection.confidence)) * 10)));
        values[index]++;
      }
    }
    return values.map((count, i) => ({ count, label: `${(i / 10).toFixed(1)}–${((i + 1) / 10).toFixed(1)}` }));
  }, [buffer, windowMs, now]);
  return <div className="h-56 w-full"><ResponsiveContainer width="100%" height="100%"><BarChart data={buckets} margin={{ top: 8, right: 8, left: -18, bottom: 4 }}><CartesianGrid strokeDasharray="3 3" stroke="var(--border)" /><XAxis dataKey="label" tick={{ fill: "var(--muted-foreground)", fontSize: 9 }} interval={0} /><YAxis allowDecimals={false} tick={{ fill: "var(--muted-foreground)", fontSize: 10 }} /><Tooltip labelFormatter={(label) => `Confidence ${label}`} contentStyle={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 10, color: "var(--foreground)" }} /><Bar dataKey="count" name="Detections" fill="var(--chart-2)" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer></div>;
}

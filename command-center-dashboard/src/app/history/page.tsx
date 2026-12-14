"use client";

import { useMemo, useState, type ReactNode } from "react";
import { Activity, Clock3, History, SlidersHorizontal } from "lucide-react";
import { ResponsiveContainer, LineChart, Line, CartesianGrid, XAxis, YAxis, Tooltip, Legend } from "recharts";
import { useDashboardStore } from "@/lib/store/dashboardStore";
import { useNow } from "@/hooks/useNow";

const RANGE_OPTIONS = [
  { label: "1 hour", value: 60 * 60_000, buckets: 30 },
  { label: "6 hours", value: 6 * 60 * 60_000, buckets: 36 },
  { label: "24 hours", value: 24 * 60 * 60_000, buckets: 48 },
  { label: "7 days", value: 7 * 24 * 60 * 60_000, buckets: 56 },
] as const;

export default function HistoryPage() {
  const telemetry = useDashboardStore((s) => s.telemetryBuffer);
  const devices = useDashboardStore((s) => s.devices);
  const [range, setRange] = useState<number>(RANGE_OPTIONS[0].value);
  const [deviceId, setDeviceId] = useState("all");
  const option = RANGE_OPTIONS.find((x) => x.value === range) ?? RANGE_OPTIONS[0];
  const now = useNow();
  const rollups = useDashboardStore((s) => s.rollups);
  const rollupVersion = useDashboardStore((s) => s.rollupVersion);
  const selectedDevice = deviceId === "all" ? null : deviceId;

  // Charts read rollups, so they cover the full range (up to 7 days) and
  // survive reloads. The raw buffer is only used for the records table.
  const data = useMemo(() => {
    const points = rollups.trend(now, range, option.buckets, selectedDevice);
    return points.map((point) => ({
      timestamp: point.timestamp,
      detections: point.detections,
      messages: point.messages,
      time: new Date(point.timestamp).toLocaleString([], range <= 6 * 60 * 60_000 ? { hour: "2-digit", minute: "2-digit" } : { month: "short", day: "numeric", hour: "2-digit" }),
      avgConfidence: point.avgConfidence === null ? null : Number((point.avgConfidence * 100).toFixed(1)),
    }));
    // rollupVersion is the change signal for the in-place mutable rollup store.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rollups, rollupVersion, range, selectedDevice, option.buckets, now]);

  const summary = useMemo(() => {
    const totals = rollups.totals(now - range, now, selectedDevice);
    return {
      detections: totals.detections,
      average: totals.detections > 0 ? totals.confidenceSum / totals.detections : null,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rollups, rollupVersion, range, selectedDevice, now]);
  const total = summary.detections;
  const averageConfidence = summary.average === null ? 0 : summary.average * 100;
  const confidenceSamples = summary.average === null ? 0 : total;

  return <main className="space-y-6">
    <section className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
      <div><p className="mb-2 text-xs font-semibold uppercase tracking-[0.2em] text-primary">Operations / Analytics</p>
        <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">Historical analytics</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">Detection volume and confidence trends for up to seven days, kept in this browser as per-minute and per-quarter-hour rollups.</p></div>
      <div className="flex flex-wrap gap-2">
        <label className="flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs text-muted-foreground"><SlidersHorizontal className="size-3.5" /> Device
          <select value={deviceId} onChange={(e) => setDeviceId(e.target.value)} className="bg-transparent text-sm font-medium text-foreground outline-none"><option value="all">All devices</option>{Object.keys(devices).sort().map((id) => <option key={id} value={id}>{id}</option>)}</select>
        </label>
        <div className="inline-flex rounded-lg border border-border bg-card p-1">{RANGE_OPTIONS.map((o) => <button key={o.value} onClick={() => setRange(o.value)} className={`rounded-md px-3 py-2 text-xs font-medium ${range === o.value ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}>{o.label}</button>)}</div>
      </div>
    </section>

    <section className="grid gap-3 sm:grid-cols-3">
      <Summary label="Detections in range" value={total.toLocaleString()} icon={<Activity className="size-4" />} />
      <Summary label="Average confidence" value={confidenceSamples ? `${averageConfidence.toFixed(1)}%` : "—"} icon={<Activity className="size-4" />} />
      <Summary label="Telemetry records retained" value={telemetry.length.toLocaleString()} icon={<History className="size-4" />} />
    </section>

    <section className="grid gap-5 xl:grid-cols-2">
      <ChartPanel title="Detection count trend" description="Number of detections per time bucket.">
        <ResponsiveContainer width="100%" height="100%"><LineChart data={data} margin={{ top: 10, right: 12, left: -16, bottom: 4 }}><CartesianGrid strokeDasharray="3 3" stroke="var(--border)" /><XAxis dataKey="time" tick={{ fill: "var(--muted-foreground)", fontSize: 10 }} minTickGap={24} /><YAxis allowDecimals={false} tick={{ fill: "var(--muted-foreground)", fontSize: 10 }} /><Tooltip contentStyle={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 10, color: "var(--foreground)" }} /><Legend /><Line type="monotone" dataKey="detections" name="Detections" stroke="var(--chart-1)" strokeWidth={2.5} dot={false} activeDot={{ r: 4 }} /></LineChart></ResponsiveContainer>
      </ChartPanel>
      <ChartPanel title="Average confidence trend" description="Mean confidence of detections in each time bucket.">
        <ResponsiveContainer width="100%" height="100%"><LineChart data={data} margin={{ top: 10, right: 12, left: -12, bottom: 4 }}><CartesianGrid strokeDasharray="3 3" stroke="var(--border)" /><XAxis dataKey="time" tick={{ fill: "var(--muted-foreground)", fontSize: 10 }} minTickGap={24} /><YAxis domain={[0, 100]} unit="%" tick={{ fill: "var(--muted-foreground)", fontSize: 10 }} /><Tooltip formatter={(value) => value == null ? "No detections" : [`${value}%`, "Average confidence"]} contentStyle={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 10, color: "var(--foreground)" }} /><Legend /><Line type="monotone" dataKey="avgConfidence" name="Average confidence" stroke="var(--chart-2)" strokeWidth={2.5} dot={false} connectNulls={false} activeDot={{ r: 4 }} /></LineChart></ResponsiveContainer>
      </ChartPanel>
    </section>

    <section className="rounded-xl border border-border bg-card p-4 sm:p-5"><div className="flex items-center gap-2"><Clock3 className="size-4 text-primary" /><h2 className="font-semibold text-foreground">Recent telemetry records</h2></div><p className="mt-1 text-xs text-muted-foreground">Latest 20 received messages matching the selected device.</p>
      <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[620px] text-left text-sm"><thead className="text-xs text-muted-foreground"><tr><th className="pb-2">Timestamp</th><th className="pb-2">Device</th><th className="pb-2">Domain</th><th className="pb-2 text-right">Detections</th><th className="pb-2 text-right">Latency</th></tr></thead><tbody className="divide-y divide-border">{telemetry.filter((m) => deviceId === "all" || m.deviceId === deviceId).slice(-20).reverse().map((m, i) => <tr key={`${m.deviceId}-${m.timestamp}-${i}`}><td className="py-2.5 text-xs text-muted-foreground">{new Date(m.timestamp).toLocaleString()}</td><td className="py-2.5 font-medium text-foreground">{m.deviceId}</td><td className="py-2.5 text-muted-foreground">{m.domain ?? "—"}</td><td className="py-2.5 text-right tabular-nums">{m.detections.length}</td><td className="py-2.5 text-right tabular-nums">{m.metrics.latencyMs.toFixed(1)} ms</td></tr>)}</tbody></table></div>
    </section>
    <p className="text-xs leading-5 text-muted-foreground">Retention: charts use rollups kept for up to seven days (per-minute for the last six hours, per-15-minutes after that); raw records are kept for 15 minutes. Charts after a refresh use the restored local history; records are not shared across browsers or operators.</p>
  </main>;
}
function Summary({ label, value, icon }: { label: string; value: string; icon: React.ReactNode }) { return <div className="rounded-xl border border-border bg-card p-4"><div className="flex items-center gap-2 text-xs text-muted-foreground">{icon}{label}</div><p className="mt-2 text-2xl font-semibold tabular-nums text-foreground">{value}</p></div>; }
function ChartPanel({ title, description, children }: { title: string; description: string; children: ReactNode }) { return <section className="rounded-xl border border-border bg-card p-4 sm:p-5"><h2 className="font-semibold text-foreground">{title}</h2><p className="mt-1 text-xs text-muted-foreground">{description}</p><div className="mt-4 h-72">{children}</div></section>; }

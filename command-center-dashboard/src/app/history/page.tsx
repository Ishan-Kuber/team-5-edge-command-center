"use client";

import { useMemo, useState, type ReactNode } from "react";
import { Activity, Clock3, History, SlidersHorizontal } from "lucide-react";
import { ResponsiveContainer, LineChart, Line, CartesianGrid, XAxis, YAxis, Tooltip, Legend } from "recharts";
import { useDashboardStore } from "@/lib/store/dashboardStore";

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
  const data = useMemo(() => {
    const now = Date.now(), start = now - range, bucketMs = range / option.buckets;
    const buckets = Array.from({ length: option.buckets }, (_, i) => ({
      timestamp: start + (i + 0.5) * bucketMs, detections: 0, confidenceTotal: 0, confidenceCount: 0,
    }));
    for (const message of telemetry) {
      if (message.timestamp < start || message.timestamp > now || (deviceId !== "all" && message.deviceId !== deviceId)) continue;
      const index = Math.min(option.buckets - 1, Math.max(0, Math.floor((message.timestamp - start) / bucketMs)));
      buckets[index].detections += message.detections.length;
      for (const detection of message.detections) { buckets[index].confidenceTotal += detection.confidence; buckets[index].confidenceCount++; }
    }
    return buckets.map((b) => ({
      ...b, time: new Date(b.timestamp).toLocaleString([], range <= 6 * 60 * 60_000 ? { hour: "2-digit", minute: "2-digit" } : { month: "short", day: "numeric", hour: "2-digit" }),
      avgConfidence: b.confidenceCount ? Number((b.confidenceTotal / b.confidenceCount * 100).toFixed(1)) : null,
    }));
  }, [telemetry, range, deviceId, option.buckets]);
  const total = data.reduce((sum, b) => sum + b.detections, 0);
  const confidenceSamples = data.reduce((sum, b) => sum + b.confidenceCount, 0);
  const averageConfidence = confidenceSamples ? data.reduce((sum, b) => sum + b.confidenceTotal, 0) / confidenceSamples * 100 : 0;

  return <main className="space-y-6">
    <section className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
      <div><p className="mb-2 text-xs font-semibold uppercase tracking-[0.2em] text-primary">Operations / Analytics</p>
        <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">Historical analytics</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">Detection volume and confidence trends reconstructed from telemetry retained in this browser across sessions.</p></div>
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
    <p className="text-xs leading-5 text-muted-foreground">Retention: telemetry is saved in this browser for up to seven days (maximum 10,000 records). Charts after a refresh use the restored local history; records are not shared across browsers or operators.</p>
  </main>;
}
function Summary({ label, value, icon }: { label: string; value: string; icon: React.ReactNode }) { return <div className="rounded-xl border border-border bg-card p-4"><div className="flex items-center gap-2 text-xs text-muted-foreground">{icon}{label}</div><p className="mt-2 text-2xl font-semibold tabular-nums text-foreground">{value}</p></div>; }
function ChartPanel({ title, description, children }: { title: string; description: string; children: ReactNode }) { return <section className="rounded-xl border border-border bg-card p-4 sm:p-5"><h2 className="font-semibold text-foreground">{title}</h2><p className="mt-1 text-xs text-muted-foreground">{description}</p><div className="mt-4 h-72">{children}</div></section>; }

"use client";

import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { AlertTriangle, Bell, Check, Plus, Trash2, VolumeX } from "lucide-react";
import { useNow } from "@/hooks/useNow";
import { useDashboardStore } from "@/lib/store/dashboardStore";
import type { AlertRule } from "@/lib/types";
import { getOperatorId } from "@/lib/operator";

const CLASS_OPTIONS = ["healthy_crop", "dead_crop", "cargo_ship", "passenger_ship", "open", "short"];
const METRIC_LABELS: Record<AlertRule["metricType"], string> = {
  detection_count: "detection count",
  confidence: "lowest confidence",
  detection_rate: "detection rate",
  class_count: "class count",
};

const WINDOW_OPTIONS = [
  { label: "1 minute", value: 60_000 }, { label: "5 minutes", value: 300_000 },
  { label: "15 minutes", value: 900_000 }, { label: "1 hour", value: 3_600_000 },
  { label: "24 hours", value: 86_400_000 },
];
const SILENCE_OPTIONS = [{ label: "15 minutes", value: 15 }, { label: "30 minutes", value: 30 }, { label: "1 hour", value: 60 }, { label: "4 hours", value: 240 }, { label: "12 hours", value: 720 }, { label: "24 hours", value: 1440 }];

export default function AlertsPage() {
  const alerts = useDashboardStore((s) => s.alerts);
  const devices = useDashboardStore((s) => s.devices);
  const rules = useDashboardStore((s) => s.alertRules);
  const addRule = useDashboardStore((s) => s.addAlertRule);
  const deleteRule = useDashboardStore((s) => s.deleteAlertRule);
  const acknowledge = useDashboardStore((s) => s.acknowledgeAlert);
  const silence = useDashboardStore((s) => s.silenceAlertRule);
  const [statusFilter, setStatusFilter] = useState("all");
  const [severityFilter, setSeverityFilter] = useState("all");
  const [rangeFilter, setRangeFilter] = useState("all");
  const [name, setName] = useState("High detection volume");
  const [metricType, setMetricType] = useState<AlertRule["metricType"]>("detection_count");
  const [deviceScope, setDeviceScope] = useState("all");
  const [classLabel, setClassLabel] = useState(CLASS_OPTIONS[1]);
  const [operator, setOperator] = useState<AlertRule["operator"]>("gte");
  const [threshold, setThreshold] = useState("10");
  const [windowMs, setWindowMs] = useState(60_000);
  const [severity, setSeverity] = useState<AlertRule["severity"]>("warning");
  const [silenceMinutes, setSilenceMinutes] = useState(60);
  const [formError, setFormError] = useState("");
  const now = useNow();
  const filtered = useMemo(() => alerts.filter((a) => {
    if (statusFilter === "active" && a.acknowledged) return false;
    if (statusFilter === "acknowledged" && !a.acknowledged) return false;
    if (severityFilter !== "all" && a.severity !== severityFilter) return false;
    if (rangeFilter === "24h" && a.timestamp < now - 86_400_000) return false;
    if (rangeFilter === "7d" && a.timestamp < now - 7 * 86_400_000) return false;
    return true;
  }).sort((a, b) => b.timestamp - a.timestamp), [alerts, statusFilter, severityFilter, rangeFilter, now]);
  const activeCount = alerts.filter((a) => !a.acknowledged).length;

  function createRule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = Number(threshold);
    if (metricType === "class_count" && !CLASS_OPTIONS.includes(classLabel)) { setFormError("Choose a detection class for this rule."); return; }
    if (!name.trim() || !Number.isFinite(value) || value < 0 || (metricType === "confidence" && value > 1)) { setFormError(metricType === "confidence" ? "Enter a rule name and a confidence threshold between 0 and 1." : "Enter a rule name and a valid non-negative threshold."); return; }
    const rule: AlertRule = { id: `rule-${crypto.randomUUID()}`, name: name.trim(), metricType, ...(metricType === "detection_rate" ? { deviceId: deviceScope } : {}), ...(metricType === "class_count" ? { classLabel } : {}), operator, threshold: value, timeWindowMs: windowMs, severity, silencedUntil: null };
    addRule(rule); setFormError(""); setName("");
  }

  return <main className="space-y-6">
    <section className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end"><div><p className="mb-2 text-xs font-semibold uppercase tracking-[0.2em] text-primary">Operations / Events</p><h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">Alert management</h1><p className="mt-2 text-sm leading-6 text-muted-foreground">Create threshold rules, acknowledge events, and silence noisy rules.</p></div><div className="rounded-xl border border-border bg-card px-4 py-3"><p className="text-xs text-muted-foreground">Active unacknowledged alerts</p><p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">{activeCount}</p></div></section>

    <section className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
      <div className="min-w-0 rounded-xl border border-border bg-card p-4 sm:p-5"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-semibold text-foreground">Alert history</h2><p className="mt-1 text-xs text-muted-foreground">Newest first · {filtered.length} matching records</p></div><div className="flex flex-wrap gap-2"><select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="rounded-lg border border-border bg-background px-2.5 py-2 text-xs text-foreground"><option value="all">All statuses</option><option value="active">Active</option><option value="acknowledged">Acknowledged</option></select><select value={severityFilter} onChange={(e) => setSeverityFilter(e.target.value)} className="rounded-lg border border-border bg-background px-2.5 py-2 text-xs text-foreground"><option value="all">All severity</option><option value="critical">Critical</option><option value="warning">Warning</option><option value="informational">Informational</option></select><select value={rangeFilter} onChange={(e) => setRangeFilter(e.target.value)} className="rounded-lg border border-border bg-background px-2.5 py-2 text-xs text-foreground"><option value="all">All time</option><option value="24h">Last 24 hours</option><option value="7d">Last 7 days</option></select></div></div>
        <div className="mt-4 overflow-x-auto rounded-lg border border-border"><table className="w-full min-w-[760px] text-left text-sm"><thead className="bg-muted text-xs text-muted-foreground"><tr><th className="px-3 py-3">Alert / Rule</th><th className="px-3 py-3">Severity</th><th className="px-3 py-3">Timestamp</th><th className="px-3 py-3 text-right">Value</th><th className="px-3 py-3">Action</th></tr></thead><tbody className="divide-y divide-border">{filtered.map((a) => <tr key={a.id}><td className="px-3 py-3"><p className="font-medium text-foreground">{a.ruleName}</p><p className="mt-0.5 text-[11px] text-muted-foreground">{a.ruleId}{a.deviceId ? ` · ${a.deviceId}` : ""}</p></td><td className="px-3 py-3"><Severity severity={a.severity} /></td><td className="px-3 py-3 text-xs text-muted-foreground">{new Date(a.timestamp).toLocaleString()}</td><td className="px-3 py-3 text-right font-mono tabular-nums">{a.metricValue.toFixed(3)}</td><td className="px-3 py-3">{a.acknowledged ? <span className="text-xs text-muted-foreground">Acknowledged</span> : <button onClick={() => acknowledge(a.id, getOperatorId())} className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-muted"><Check className="size-3.5" /> Acknowledge</button>}</td></tr>)}</tbody></table>{filtered.length === 0 && <div className="p-8 text-center text-sm text-muted-foreground"><Bell className="mx-auto mb-2 size-5" />No alerts match these filters.</div>}</div>
      </div>

      <aside className="space-y-5">
        <section className="rounded-xl border border-border bg-card p-4 sm:p-5"><div className="flex items-center gap-2"><Plus className="size-4 text-primary" /><h2 className="font-semibold text-foreground">Create alert rule</h2></div><form onSubmit={createRule} className="mt-4 space-y-3">
          <Field label="Rule name"><input value={name} onChange={(e) => setName(e.target.value)} required className="control" placeholder="e.g. Low confidence detections" /></Field>
          <Field label="Metric"><select value={metricType} onChange={(e) => setMetricType(e.target.value as AlertRule["metricType"])} className="control"><option value="detection_count">Detection count</option><option value="detection_rate">Detection rate (per second)</option><option value="confidence">Lowest confidence (0–1)</option><option value="class_count">Class count</option></select></Field>
          {metricType === "class_count" && <Field label="Detection class"><select value={classLabel} onChange={(e) => setClassLabel(e.target.value)} className="control">{CLASS_OPTIONS.map((c) => <option key={c} value={c}>{c}</option>)}</select></Field>}
          {metricType === "detection_rate" && <Field label="Device scope"><select value={deviceScope} onChange={(e) => setDeviceScope(e.target.value)} className="control"><option value="all">Each reporting device</option>{Object.keys(devices).sort().map((id) => <option key={id} value={id}>{id}</option>)}</select></Field>}
          <div className="grid grid-cols-2 gap-2"><Field label="Operator"><select value={operator} onChange={(e) => setOperator(e.target.value as AlertRule["operator"])} className="control"><option value="gt">Greater than</option><option value="gte">Greater or equal</option><option value="lt">Less than</option><option value="lte">Less or equal</option></select></Field><Field label="Threshold"><input type="number" min="0" step="any" value={threshold} onChange={(e) => setThreshold(e.target.value)} className="control" required /></Field></div>
          <Field label="Evaluation window"><select value={windowMs} onChange={(e) => setWindowMs(Number(e.target.value))} className="control">{WINDOW_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></Field>
          <Field label="Severity"><select value={severity} onChange={(e) => setSeverity(e.target.value as AlertRule["severity"])} className="control"><option value="critical">Critical</option><option value="warning">Warning</option><option value="informational">Informational</option></select></Field>
          {formError && <p role="alert" className="text-xs text-destructive">{formError}</p>}<button type="submit" className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground hover:opacity-90"><Plus className="size-4" /> Create rule</button>
        </form></section>

        <section className="rounded-xl border border-border bg-card p-4 sm:p-5"><div className="flex items-center justify-between gap-3"><div><h2 className="font-semibold text-foreground">Configured rules</h2><p className="mt-1 text-xs text-muted-foreground">{rules.length} active rule definitions</p></div><AlertTriangle className="size-4 text-muted-foreground" /></div>
          <div className="mt-3 space-y-3">{rules.map((r) => <article key={r.id} className="rounded-lg border border-border bg-muted/40 p-3"><div className="flex items-start justify-between gap-2"><div className="min-w-0"><p className="truncate text-sm font-medium text-foreground">{r.name}</p><p className="mt-1 text-xs text-muted-foreground">{METRIC_LABELS[r.metricType]}{r.classLabel ? ` · ${r.classLabel}` : ""} {({gt:">",gte:"≥",lt:"<",lte:"≤"})[r.operator]} {r.threshold} · {WINDOW_OPTIONS.find((o) => o.value === r.timeWindowMs)?.label ?? `${r.timeWindowMs / 60000} min`}{r.deviceId ? ` · ${r.deviceId === "all" ? "each device" : r.deviceId}` : ""}</p></div><Severity severity={r.severity} /></div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2"><span className="text-[11px] text-muted-foreground">{r.silencedUntil && r.silencedUntil > now ? `Silenced until ${new Date(r.silencedUntil).toLocaleTimeString()}` : "Notifications enabled"}</span><div className="flex gap-1.5"><select aria-label={`Silence duration for ${r.name}`} value={silenceMinutes} onChange={(e) => setSilenceMinutes(Number(e.target.value))} className="max-w-28 rounded-md border border-border bg-background px-2 py-1 text-[11px] text-foreground">{SILENCE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select><button title="Silence rule" onClick={() => silence(r.id, silenceMinutes * 60_000)} className="rounded-md border border-border p-1.5 text-muted-foreground hover:bg-background hover:text-foreground"><VolumeX className="size-3.5" /></button><button title="Delete rule" onClick={() => deleteRule(r.id)} className="rounded-md border border-border p-1.5 text-muted-foreground hover:bg-background hover:text-destructive"><Trash2 className="size-3.5" /></button></div></div></article>)}{rules.length === 0 && <p className="rounded-lg border border-dashed border-border p-5 text-center text-xs text-muted-foreground">No rules configured. Create one above to begin evaluating telemetry.</p>}</div>
        </section>
      </aside>
    </section>
    <section className="rounded-xl border border-border bg-card p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3"><div><h2 className="font-semibold text-foreground">Acknowledged alerts</h2><p className="mt-1 text-xs text-muted-foreground">Resolved records retained separately from active alerts.</p></div><span className="rounded-full border border-border bg-muted px-2.5 py-1 text-xs text-muted-foreground">{alerts.filter((alert) => alert.acknowledged).length}</span></div>
      <div className="mt-3 divide-y divide-border">{alerts.filter((alert) => alert.acknowledged).sort((a, b) => b.timestamp - a.timestamp).map((alert) => <div key={`ack-${alert.id}`} className="flex flex-wrap items-center justify-between gap-2 py-3"><div><p className="text-sm font-medium text-foreground">{alert.ruleName}</p><p className="mt-0.5 text-xs text-muted-foreground">Acknowledged by {alert.acknowledgedBy ?? "operator"} · {alert.acknowledgedAt ? new Date(alert.acknowledgedAt).toLocaleString() : "time unavailable"}</p></div><Severity severity={alert.severity}/></div>)}{alerts.every((alert) => !alert.acknowledged) && <p className="py-5 text-center text-xs text-muted-foreground">No acknowledged alerts yet.</p>}</div>
    </section>
    <p className="text-xs leading-5 text-muted-foreground">Rules and alert history are saved in this browser and survive refreshes. Alert evaluation runs as new telemetry arrives. Shared multi-user history requires a backend persistence service.</p>
  </main>;
}
function Field({ label, children }: { label: string; children: ReactNode }) { return <label className="block space-y-1.5"><span className="text-xs font-medium text-muted-foreground">{label}</span>{children}</label>; }
function Severity({ severity }: { severity: AlertRule["severity"] }) { const cls = severity === "critical" ? "cc-critical-border cc-critical-soft cc-critical" : severity === "warning" ? "cc-warning-border cc-warning-soft cc-warning" : "cc-info-border cc-info-soft cc-info"; return <span className={`inline-flex shrink-0 rounded-full border px-2 py-1 text-[10px] font-semibold uppercase ${cls}`}>{severity}</span>; }

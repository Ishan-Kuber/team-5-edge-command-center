"use client";
import { useEffect, useRef, useState } from "react";
import { BellRing, X } from "lucide-react";
import { useDashboardStore } from "@/lib/store/dashboardStore";
import type { Alert } from "@/lib/types";

export default function AlertNotification() {
  const alerts = useDashboardStore((state) => state.alerts);
  const [visible, setVisible] = useState<Alert | null>(null);
  const latestId = useRef<string | null>(null);
  useEffect(() => {
    const latest = [...alerts].sort((a, b) => b.timestamp - a.timestamp)[0];
    if (!latest) { latestId.current = null; return; }
    if (latestId.current === null) { latestId.current = latest.id; return; }
    if (latest.id !== latestId.current) {
      latestId.current = latest.id;
      setVisible(latest);
      const timer = window.setTimeout(() => setVisible(null), 5_000);
      return () => window.clearTimeout(timer);
    }
  }, [alerts]);
  if (!visible) return null;
  return <aside role="alert" aria-live="assertive" className="fixed right-4 top-24 z-[1400] w-[min(24rem,calc(100vw-2rem))] rounded-xl border border-amber-500/40 bg-card p-4 text-card-foreground shadow-2xl">
    <div className="flex items-start gap-3"><BellRing className="mt-0.5 size-4 shrink-0 text-amber-500"/><div className="min-w-0 flex-1"><p className="text-sm font-semibold">{visible.ruleName}</p><p className="mt-1 text-xs text-muted-foreground">{visible.severity.toUpperCase()} alert · value {visible.metricValue.toFixed(3)}{visible.deviceId ? ` · ${visible.deviceId}` : ""}</p><p className="mt-1 text-[11px] text-muted-foreground">{new Date(visible.timestamp).toLocaleTimeString()}</p></div><button aria-label="Dismiss alert notification" onClick={() => setVisible(null)} className="rounded p-1 text-muted-foreground hover:bg-muted"><X className="size-4"/></button></div>
  </aside>;
}

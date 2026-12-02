"use client";
import { useDashboardStore } from "@/lib/store/dashboardStore";
import { hasMqttConfig, hasWebSocketConfig } from "../connection-config";

export default function LiveStatus() {
  const mqtt = useDashboardStore((state) => state.mqttConnected);
  const websocket = useDashboardStore((state) => state.wsConnected);
  const Item = ({ label, connected, configured }: { label: string; connected: boolean; configured: boolean }) => (
    <span className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-2 text-[11px]">
      <span className={`size-1.5 rounded-full ${connected ? "bg-emerald-500" : configured ? "bg-amber-500" : "bg-muted-foreground"}`} />
      <span className="text-muted-foreground">{label}</span>
      <span className={connected ? "font-semibold text-emerald-500" : "text-muted-foreground"}>{connected ? "Connected" : configured ? "Disconnected" : "Not configured"}</span>
    </span>
  );
  return <div className="flex flex-wrap items-center gap-1.5"><Item label="MQTT" connected={mqtt} configured={hasMqttConfig}/><Item label="WebSocket" connected={websocket} configured={hasWebSocketConfig}/></div>;
}

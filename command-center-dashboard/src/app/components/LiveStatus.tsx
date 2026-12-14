"use client";
import { useDashboardStore } from "@/lib/store/dashboardStore";
import { hasMqttConfig } from "../connection-config";

export default function LiveStatus() {
  const mqtt = useDashboardStore((state) => state.mqttConnected);
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-2 text-[11px]">
        <span className={`size-1.5 rounded-full ${mqtt ? "bg-emerald-500" : hasMqttConfig ? "bg-amber-500" : "bg-muted-foreground"}`} />
        <span className="text-muted-foreground">MQTT</span>
        <span className={mqtt ? "font-semibold text-emerald-500" : "text-muted-foreground"}>
          {mqtt ? "Connected" : hasMqttConfig ? "Disconnected" : "Not configured"}
        </span>
      </span>
    </div>
  );
}

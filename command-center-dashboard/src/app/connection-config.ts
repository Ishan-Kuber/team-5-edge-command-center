/**
 * Team 5B v1.1 handoff defaults (final topic prefix f6c42d8a91b73e50).
 * Their emitter publishes to broker.hivemq.com; the browser dashboard reads the same
 * inference topic over HiveMQ's secure WebSocket listener.
 * Override with NEXT_PUBLIC_MQTT_BROKER_URL / NEXT_PUBLIC_MQTT_TOPICS.
 */
function isBrowserWebSocketUrl(value: string): boolean {
  if (!value || value.includes("<") || value.includes(">")) return false;
  try {
    const parsed = new URL(value);
    return (parsed.protocol === "ws:" || parsed.protocol === "wss:") &&
      !parsed.username && !parsed.password && !parsed.search && !parsed.hash;
  } catch { return false; }
}

export const mqttBrokerUrl = (process.env.NEXT_PUBLIC_MQTT_BROKER_URL ??
  "wss://broker.hivemq.com:8884/mqtt").trim();
export const mqttTopics = (process.env.NEXT_PUBLIC_MQTT_TOPICS ??
  "accionlab/team5b/f6c42d8a91b73e50/inference").split(",")
  .map((topic) => topic.trim()).filter((topic) => topic.length > 0 && !topic.includes("<") && !topic.includes(">"));
export const hasMqttConfig = isBrowserWebSocketUrl(mqttBrokerUrl) && mqttTopics.length > 0;
export const telemetryMode = (process.env.NEXT_PUBLIC_TELEMETRY_MODE ?? "relay") as "relay" | "direct";

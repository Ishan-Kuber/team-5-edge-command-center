/**
 * Team 5B handoff defaults.
 * Their checked-in emitter defaults to broker.hivemq.com:1883 and
 * telemetry/edge/team5b/inference. Browser clients use HiveMQ's WS listener.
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
  "telemetry/edge/team5b/inference,edge/telemetry/#").split(",")
  .map((topic) => topic.trim()).filter((topic) => topic.length > 0 && !topic.includes("<") && !topic.includes(">"));
export const webSocketUrl = (process.env.NEXT_PUBLIC_WEBSOCKET_URL ?? "").trim();
export const hasMqttConfig = isBrowserWebSocketUrl(mqttBrokerUrl) && mqttTopics.length > 0;
export const hasWebSocketConfig = isBrowserWebSocketUrl(webSocketUrl);

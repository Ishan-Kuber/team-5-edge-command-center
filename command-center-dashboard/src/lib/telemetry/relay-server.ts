import mqtt, { type MqttClient } from "mqtt";

type Listener = (line: string) => void;

const MAX_PAYLOAD_BYTES = 128 * 1024; // thumbnails are ~25 KB base64; leave headroom
const MAX_SUBSCRIBERS = 50;

// One broker connection per server process, fanned out to all browser streams.
let client: MqttClient | null = null;
const listeners = new Set<Listener>();

function topics(): string[] {
  return (process.env.MQTT_RELAY_TOPICS || "accionlab/team5b/f6c42d8a91b73e50/inference")
    .split(",").map((t) => t.trim()).filter(Boolean);
}

function ensureClient(): MqttClient {
  if (client) return client;
  const url = process.env.MQTT_RELAY_URL;
  if (!url || !url.startsWith("mqtts://")) {
    throw new Error("MQTT_RELAY_URL must be an mqtts:// (TLS) URL");
  }
  client = mqtt.connect(url, {
    username: process.env.MQTT_RELAY_USERNAME || undefined,
    password: process.env.MQTT_RELAY_PASSWORD || undefined,
    rejectUnauthorized: true, // verify broker certificate; never disable
    reconnectPeriod: 5000,
    clientId: `cc-relay-${Math.random().toString(16).slice(2, 10)}`,
  });
  client.on("connect", () => {
    for (const t of topics()) client!.subscribe(t, { qos: 1 });
  });
  client.on("message", (_topic, payload) => {
    if (payload.length > MAX_PAYLOAD_BYTES) return;
    let parsed: unknown;
    try { parsed = JSON.parse(payload.toString("utf8")); } catch { return; }
    // Re-serialise to a single line so it is a valid SSE data field.
    const line = JSON.stringify(parsed);
    listeners.forEach((l) => l(line));
  });
  client.on("error", (err) => console.warn("MQTT relay error:", err.message));
  return client;
}

export function subscribe(listener: Listener): () => void {
  if (listeners.size >= MAX_SUBSCRIBERS) throw new Error("Too many stream clients");
  ensureClient();
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

import mqtt, { type MqttClient } from 'mqtt';
import { BaseTelemetryConsumer } from '@/lib/telemetry/base-consumer';
import type { MqttConsumerConfig } from '@/lib/types';

export class MqttConsumer extends BaseTelemetryConsumer {
  private client: MqttClient | null = null;
  private readonly brokerUrl: string;
  private readonly topics: string[];
  private readonly clientId: string;

  constructor(config: MqttConsumerConfig) {
    super(config.reconnectMaxInterval, config.connectTimeoutMs ?? 5000);
    this.brokerUrl = config.brokerUrl;
    this.topics = config.topics;
    this.clientId =
      config.clientId ?? `dashboard-${Math.random().toString(16).slice(2, 10)}`;
  }

  protected openConnection(): void {
    // A manual retry can happen while an earlier client is still connecting.
    // Retire it before replacing it so that only one client is authoritative.
    this.closeConnection();

    // We drive reconnection ourselves via BaseTelemetryConsumer's backoff,
    // so mqtt.js's own reconnect is disabled to avoid two competing loops.
    const client = mqtt.connect(this.brokerUrl, {
      clientId: this.clientId,
      reconnectPeriod: 0,
      connectTimeout: this.connectTimeoutMs,
      clean: true,
    });
    this.client = client;

    client.on('connect', () => {
      // Ignore late events from a client that was already retired. This is
      // especially important during React Strict Mode's setup/cleanup cycle.
      if (this.client !== client) return;

      client.subscribe(this.topics, { qos: 0 }, (err) => {
        if (this.client !== client) return;
        if (err) {
          this.handleError(err);
          return;
        }
        this.onOpen();
      });
    });

    client.on('message', (_topic, payload) => {
      if (this.client !== client) return;
      this.handlePayload(payload.toString());
    });

    client.on('error', (err) => {
      if (this.client !== client) return;
      this.handleError(err);
    });

    client.on('close', () => {
      if (this.client !== client) return;
      this.onClose();
    });
  }

  protected closeConnection(): void {
    const client = this.client;
    if (!client) return;

    // Detach first. Any late connect/message/close callbacks from this client
    // will now fail the identity check above and cannot affect a newer client.
    this.client = null;

    // mqtt.js is EventEmitter-based. Removing every listener before ending a
    // still-connecting client can leave a late socket/CONNACK error with no
    // 'error' listener; Node-style EventEmitters then throw it as uncaught.
    // Keep a harmless error listener on the retired client while it shuts down.
    client.removeAllListeners();
    client.on('error', () => {
      // Expected late errors from an intentionally retired client are ignored.
    });

    try {
      client.end(true);
    } catch {
      // Teardown is best-effort; the client is already detached and cannot
      // change the active consumer's connection state.
    }
  }
}

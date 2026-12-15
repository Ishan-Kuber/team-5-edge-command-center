"use client";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Radio, RotateCw } from "lucide-react";
import { MqttConsumer } from "@/lib/telemetry/mqtt-consumer";
import { RelayTelemetryConsumer } from "@/lib/telemetry/relay-consumer";
import { useDashboardStore } from "@/lib/store/dashboardStore";
import type {
  ConnectionState,
  ConnectionStatus,
  TelemetryConsumer,
  TelemetryMessage,
} from "@/lib/types";
import { hasMqttConfig, mqttBrokerUrl, mqttTopics, telemetryMode } from "../connection-config";

const RECONNECT_NOTICE_MS = 30_000;
const FAILURE_NOTICE_MS = 60_000;

// If no valid Team 5B telemetry arrives for 10 seconds, show the feed as
// disconnected even if the socket itself remains connected.
const TELEMETRY_TIMEOUT_MS = 10_000;

const DEDUPE_TTL_MS = 30_000;
const MAX_DEDUPE_ENTRIES = 2_000;

// Relay mode reads from our authenticated server; direct mode talks to the broker.
const relayMode = telemetryMode === "relay";
const telemetryEnabled = relayMode || hasMqttConfig;
const transportLabel = relayMode ? "telemetry stream" : "MQTT";

interface LinkState {
  status: ConnectionStatus;
  disconnectedSince: number | null;
  lastError: string | null;
}

function telemetryFingerprint(message: TelemetryMessage): string {
  const detections = message.detections.map((detection) => [
    detection.classLabel,
    detection.confidence,
    detection.boundingBox.x,
    detection.boundingBox.y,
    detection.boundingBox.width,
    detection.boundingBox.height,
  ]);
  return JSON.stringify([
    message.deviceId,
    message.timestamp,
    message.location.lat,
    message.location.lng,
    message.metrics.fps,
    message.metrics.latencyMs,
    message.metrics.status,
    detections,
  ]);
}

export default function ConnectionMonitor() {
  const processTelemetry = useDashboardStore((state) => state.processTelemetry);
  const setMqttConnected = useDashboardStore((state) => state.setMqttConnected);
  const refreshDeviceStatuses = useDashboardStore((state) => state.refreshDeviceStatuses);
  const hydratePersistentState = useDashboardStore((state) => state.hydratePersistentState);
  const router = useRouter();
  const pathname = usePathname();
  // No live stream on the sign-in page: it would just get a 401 and redirect to itself.
  const enabled = telemetryEnabled && pathname !== "/login";

  const consumer = useRef<TelemetryConsumer | null>(null);
  const seenMessages = useRef(new Map<string, number>());
  // Tracks actual incoming telemetry, not the socket connection.
  const lastTelemetryAt = useRef<number | null>(null);

  const [link, setLink] = useState<LinkState>({
    status: "disconnected",
    disconnectedSince: null,
    lastError: null,
  });
  const [now, setNow] = useState(0);

  const receiveTelemetry = useCallback(
    (message: TelemetryMessage) => {
      const receivedAt = Date.now();
      const cache = seenMessages.current;

      // Drop duplicate deliveries (QoS 1 can redeliver) within the TTL.
      for (const [fingerprint, recordedAt] of cache) {
        if (receivedAt - recordedAt > DEDUPE_TTL_MS) cache.delete(fingerprint);
      }
      const fingerprint = telemetryFingerprint(message);
      if (cache.has(fingerprint)) return;
      cache.set(fingerprint, receivedAt);
      while (cache.size > MAX_DEDUPE_ENTRIES) {
        const oldest = cache.keys().next().value;
        if (oldest === undefined) break;
        cache.delete(oldest);
      }

      lastTelemetryAt.current = receivedAt;
      setMqttConnected(true);
      processTelemetry(message);
    },
    [processTelemetry, setMqttConnected],
  );

  useEffect(() => {
    hydratePersistentState();
    if (!enabled) return;

    const client: TelemetryConsumer = relayMode
      ? new RelayTelemetryConsumer(undefined, 30_000, () => router.replace("/login"))
      : new MqttConsumer({
          brokerUrl: mqttBrokerUrl,
          topics: mqttTopics,
          reconnectMaxInterval: 30_000,
        });
    consumer.current = client;

    const removeStatus = client.onStatusChange((state: ConnectionState) => {
      const connected = state.status === "connected";
      setLink((current) => ({
        status: state.status,
        lastError: state.lastError,
        disconnectedSince: connected ? null : current.disconnectedSince ?? Date.now(),
      }));
      // A connected transport is not proof that Team 5B is publishing.
      if (!connected) {
        lastTelemetryAt.current = null;
        setMqttConnected(false);
      }
    });
    const removeMessage = client.onMessage(receiveTelemetry);
    client.connect();

    return () => {
      removeStatus();
      removeMessage();
      client.disconnect();
      consumer.current = null;
      lastTelemetryAt.current = null;
      setMqttConnected(false);
    };
  }, [receiveTelemetry, setMqttConnected, hydratePersistentState, router, enabled]);

  // Mark the feed disconnected when Team 5B stops publishing.
  useEffect(() => {
    if (!enabled) return;
    const timer = window.setInterval(() => {
      const last = lastTelemetryAt.current;
      setMqttConnected(last !== null && Date.now() - last < TELEMETRY_TIMEOUT_MS);
    }, 1_000);
    return () => window.clearInterval(timer);
  }, [setMqttConnected, enabled]);

  // Device online/offline is re-evaluated every 2 seconds (Req 6.2, 10 s bound).
  useEffect(() => {
    const timer = window.setInterval(() => refreshDeviceStatuses(Date.now()), 2_000);
    return () => window.clearInterval(timer);
  }, [refreshDeviceStatuses]);

  const isDisconnected =
    enabled && link.status !== "connected" && link.disconnectedSince !== null;

  useEffect(() => {
    if (!isDisconnected) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [isDisconnected]);

  if (!isDisconnected) return null;

  const elapsed = now - (link.disconnectedSince ?? now);
  const isFailure = elapsed >= FAILURE_NOTICE_MS;
  const showNotice = elapsed >= RECONNECT_NOTICE_MS;
  if (!showNotice) return null;

  const retryConnection = () => {
    const retryAt = Date.now();
    setLink((current) => ({ ...current, disconnectedSince: retryAt }));
    setNow(retryAt);
    consumer.current?.connect();
  };

  return (
    <aside
      className={`fixed bottom-4 right-4 z-[1300] w-[min(25rem,calc(100vw-2rem))] rounded-2xl border p-4 shadow-2xl backdrop-blur-xl ${
        isFailure ? "cc-critical-border bg-muted" : "cc-warning-border bg-muted"
      }`}
      role={isFailure ? "alert" : "status"}
      aria-live={isFailure ? "assertive" : "polite"}
    >
      <div className="flex items-start gap-3">
        <span
          className={`grid size-9 shrink-0 place-items-center rounded-xl ${
            isFailure ? "cc-critical-soft cc-critical" : "cc-warning-soft cc-warning"
          }`}
        >
          {isFailure ? (
            <AlertTriangle className="size-4" aria-hidden="true" />
          ) : (
            <RotateCw className="size-4 animate-spin" aria-hidden="true" />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-foreground">
            {isFailure
              ? `Still unable to connect to the ${transportLabel}`
              : `Trying to reconnect to the ${transportLabel}…`}
          </p>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            {isFailure
              ? "Automatic retries are continuing. You can retry the connection now."
              : "The connection is not available yet; automatic retries are in progress."}
          </p>
        </div>
      </div>
      <button
        type="button"
        onClick={retryConnection}
        className="mt-3 inline-flex min-h-9 items-center gap-2 rounded-lg border cc-critical-border cc-critical-soft px-3 text-sm font-medium cc-critical transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Radio className="size-4" aria-hidden="true" />
        Retry connection
      </button>
    </aside>
  );
}

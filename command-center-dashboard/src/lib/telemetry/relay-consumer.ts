import { BaseTelemetryConsumer } from "@/lib/telemetry/base-consumer";

export class RelayTelemetryConsumer extends BaseTelemetryConsumer {
  private source: EventSource | null = null;

  constructor(
    private readonly url = "/api/telemetry/stream",
    reconnectMaxInterval = 30_000,
    private readonly onUnauthorized?: () => void,
  ) {
    super(reconnectMaxInterval, 8000);
  }

  protected openConnection(): void {
    this.source = new EventSource(this.url, { withCredentials: true });
    this.source.onopen = () => this.onOpen();
    this.source.onmessage = (event: MessageEvent) => {
      if (typeof event.data === "string") this.handlePayload(event.data);
    };
    this.source.onerror = () => {
      // EventSource moves to CLOSED on non-200 responses, including 401.
      // Stop retrying and let the caller send the user to login.
      if (this.source?.readyState === EventSource.CLOSED) {
        this.closeConnection();
        this.onUnauthorized?.();
        return;
      }
      this.handleError(new Error("Telemetry stream error"));
    };
  }

  protected closeConnection(): void {
    this.source?.close();
    this.source = null;
  }
}

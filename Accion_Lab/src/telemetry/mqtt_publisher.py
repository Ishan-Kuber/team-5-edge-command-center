"""Resilient Edge MQTT Telemetry Publisher for Team 5B.

Conforms to Requirements REQ-09, REQ-10 (Milestone B9) and Team 5C v1.1 Contract:
- Publishes canonical inference telemetry payloads according to Team 5C v1.1 specification.
- Features a thread-safe circular memory buffer (capacity >= 1,000 messages) during network disruptions.
- Marks live messages with replayed=False and flushed buffered messages with replayed=True + fresh published_at.
- Supports per-device MQTT Last Will (will_set), graceful offline shutdown, and 5s retained heartbeats.
- Implements exponential backoff reconnection with random jitter.
- Triggers explicit system alerting when disconnection lasts >= 60 seconds.
"""

from __future__ import annotations

from collections import deque
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from enum import Enum
import json
import logging
import random
import ssl
import threading
import time
from typing import Any, Callable, Dict, Optional, Union
import paho.mqtt.client as mqtt

from ..inference.schema import InferenceResult

logger = logging.getLogger("TelemetryPublisher")

DEFAULT_TOPIC_PREFIX = "accionlab/team5b/f6c42d8a91b73e50"


class ConnectionState(str, Enum):
    CONNECTED = "CONNECTED"
    CONNECTING = "CONNECTING"
    DISCONNECTED = "DISCONNECTED"
    DEGRADED_BUFFERING = "DEGRADED_BUFFERING"


class BufferOverflowPolicy(str, Enum):
    DROP_OLDEST = "drop_oldest"  # Standard FIFO ring buffer
    DROP_NEWEST = "drop_newest"


@dataclass
class TelemetryConfig:
    """Configuration for MQTT telemetry client, device lifecycle, and buffering policies."""

    broker_host: str = "broker.hivemq.com"
    broker_port: int = 1883
    topic: str = f"{DEFAULT_TOPIC_PREFIX}/inference"
    status_topic_prefix: str = f"{DEFAULT_TOPIC_PREFIX}/status"
    device_id: Optional[str] = None
    qos: int = 1
    keepalive_sec: int = 60
    client_id: Optional[str] = None
    heartbeat_interval_sec: float = 5.0
    enable_heartbeat: bool = True

    # Transport security. Off by default so local dev keeps working; enable for any real broker.
    tls_enabled: bool = False
    tls_ca_certs: Optional[str] = None  # None = system trust store
    username: Optional[str] = None
    password: Optional[str] = None

    # Resiliency parameters (conforming to REQ-10)
    buffer_capacity: int = 1000
    overflow_policy: BufferOverflowPolicy = BufferOverflowPolicy.DROP_OLDEST
    backoff_initial_sec: float = 1.0
    backoff_factor: float = 2.0
    backoff_max_sec: float = 30.0
    backoff_jitter: float = 0.2  # +/- 20% random jitter
    failure_warning_threshold_sec: float = 60.0

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


class MQTTTelemetryPublisher:
    """Thread-safe resilient MQTT publisher with circular buffer, LWT, heartbeat, and auto-reconnect."""

    def __init__(
        self,
        config: Optional[TelemetryConfig] = None,
        on_outage_warning_callback: Optional[Callable[[float], None]] = None,
    ):
        self.config = config or TelemetryConfig()
        self.on_outage_warning_callback = on_outage_warning_callback

        self._state = ConnectionState.DISCONNECTED
        self._buffer: deque = deque(maxlen=self.config.buffer_capacity)
        self._buffer_lock = threading.Lock()

        # Telemetry metrics counters
        self._total_published = 0
        self._total_buffered = 0
        self._total_dropped = 0
        self._start_time = time.time()
        self._last_connected_time: Optional[float] = None
        self._disconnected_start_time: Optional[float] = time.time()
        self._outage_warning_triggered = False
        self._current_fps: float = 0.0
        self._network_paused: bool = False

        # Reconnection & heartbeat control
        self._current_backoff = self.config.backoff_initial_sec
        self._stop_event = threading.Event()
        self._reconnect_thread: Optional[threading.Thread] = None
        self._heartbeat_thread: Optional[threading.Thread] = None

        # Paho MQTT Client setup (one client per device_id for isolated LWT)
        default_cid = (
            f"team5b_{self.config.device_id}_{int(time.time())}"
            if self.config.device_id
            else f"team5b_edge_{int(time.time())}"
        )
        client_id = self.config.client_id or default_cid
        self._client = mqtt.Client(client_id=client_id, clean_session=True)
        self._client.on_connect = self._on_connect
        self._client.on_disconnect = self._on_disconnect

        # Credentials must never travel in plaintext.
        if self.config.username and not self.config.tls_enabled:
            raise ValueError("Broker credentials require tls_enabled=True; refusing plaintext login.")
        if self.config.username:
            self._client.username_pw_set(self.config.username, self.config.password)
        if self.config.tls_enabled:
            # Certificate and hostname verification are on (CERT_REQUIRED + PROTOCOL_TLS_CLIENT).
            self._client.tls_set(
                ca_certs=self.config.tls_ca_certs,
                cert_reqs=ssl.CERT_REQUIRED,
                tls_version=ssl.PROTOCOL_TLS_CLIENT,
            )

        # Configure MQTT Last Will and Testament (must be called before connect)
        if self.config.device_id:
            will_payload = json.dumps({
                "device_id": self.config.device_id,
                "status": "offline",
                "reason": "unexpected_disconnect",
            })
            self._client.will_set(
                self.status_topic,
                payload=will_payload,
                qos=self.config.qos,
                retain=True,
            )

    @property
    def status_topic(self) -> str:
        dev = self.config.device_id or "unknown"
        return f"{self.config.status_topic_prefix.rstrip('/')}/{dev}"

    @property
    def state(self) -> ConnectionState:
        return self._state

    @property
    def buffer_size(self) -> int:
        with self._buffer_lock:
            return len(self._buffer)

    @property
    def uptime_s(self) -> int:
        return int(max(0.0, time.time() - self._start_time))

    @property
    def outage_duration_sec(self) -> float:
        if self._state == ConnectionState.CONNECTED:
            return 0.0
        if self._disconnected_start_time is None:
            return 0.0
        return max(0.0, time.time() - self._disconnected_start_time)

    def update_fps(self, fps: float) -> None:
        self._current_fps = round(float(fps), 2)

    def start(self, background_loop: bool = True) -> None:
        """Starts the MQTT client, reconnection manager, and optional heartbeat thread."""
        self._stop_event.clear()
        self._network_paused = False
        self._trigger_connect()

        if background_loop:
            self._client.loop_start()

        self._reconnect_thread = threading.Thread(
            target=self._reconnection_loop,
            name=f"MQTT-Reconnect-{self.config.device_id or 'default'}",
            daemon=True,
        )
        self._reconnect_thread.start()

        if self.config.enable_heartbeat and self.config.device_id:
            self._heartbeat_thread = threading.Thread(
                target=self._heartbeat_loop,
                name=f"MQTT-Heartbeat-{self.config.device_id}",
                daemon=True,
            )
            self._heartbeat_thread.start()

        logger.info(
            "MQTT Telemetry Publisher started. Target: %s:%d (Topic: %s, Device: %s)",
            self.config.broker_host,
            self.config.broker_port,
            self.config.topic,
            self.config.device_id,
        )

    def stop(self) -> None:
        """Publishes graceful shutdown status and stops background threads."""
        self._stop_event.set()
        if self.config.device_id and self._state == ConnectionState.CONNECTED:
            try:
                shutdown_payload = json.dumps({
                    "device_id": self.config.device_id,
                    "status": "offline",
                    "reason": "shutdown",
                })
                info = self._client.publish(
                    self.status_topic,
                    shutdown_payload,
                    qos=self.config.qos,
                    retain=True,
                )
                info.wait_for_publish(timeout=1.5)
            except Exception:
                pass
        try:
            self._client.disconnect()
            self._client.loop_stop()
        except Exception:
            pass
        self._state = ConnectionState.DISCONNECTED
        logger.info("MQTT Telemetry Publisher stopped (%s).", self.config.device_id or "default")

    def pause_network(self) -> None:
        """Simulates a device network outage (disconnects without graceful shutdown LWT suppression)."""
        self._network_paused = True
        try:
            self._client.disconnect()
        except Exception:
            pass
        self._state = ConnectionState.DEGRADED_BUFFERING
        if self._disconnected_start_time is None:
            self._disconnected_start_time = time.time()

    def resume_network(self) -> None:
        """Ends simulated network outage and triggers immediate reconnect + buffer flush."""
        self._network_paused = False
        self._trigger_connect()

    def build_heartbeat_payload(self) -> Dict[str, Any]:
        """Builds the canonical status heartbeat payload."""
        return {
            "device_id": self.config.device_id or "unknown",
            "status": "online",
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "fps": round(self._current_fps, 2),
            "uptime_s": self.uptime_s,
            "buffer_size": self.buffer_size,
            "total_dropped": self._total_dropped,
            "connection_state": self._state.value,
        }

    def publish_heartbeat(self) -> bool:
        """Publishes a retained QoS 1 heartbeat to <prefix>/status/<device_id>."""
        if not self.config.device_id or self._state != ConnectionState.CONNECTED:
            return False
        try:
            payload_str = json.dumps(self.build_heartbeat_payload())
            info = self._client.publish(
                self.status_topic,
                payload_str,
                qos=self.config.qos,
                retain=True,
            )
            return info.rc == mqtt.MQTT_ERR_SUCCESS
        except Exception as e:
            logger.debug("Heartbeat publish error for %s: %s", self.config.device_id, e)
            return False

    def _heartbeat_loop(self) -> None:
        interval = max(1.0, float(self.config.heartbeat_interval_sec))
        while not self._stop_event.wait(timeout=interval):
            if not self._network_paused and self._state == ConnectionState.CONNECTED:
                self.publish_heartbeat()

    def _trigger_connect(self) -> bool:
        """Attempts an immediate network socket connection to the broker."""
        if self._network_paused:
            return False
        self._state = ConnectionState.CONNECTING
        try:
            self._client.connect(
                host=self.config.broker_host,
                port=self.config.broker_port,
                keepalive=self.config.keepalive_sec,
            )
            return True
        except Exception as e:
            self._state = ConnectionState.DISCONNECTED
            logger.debug("Connection attempt to %s:%d failed: %s", self.config.broker_host, self.config.broker_port, e)
            return False

    def _on_connect(self, client: mqtt.Client, userdata: Any, flags: Any, rc: int) -> None:
        if rc == 0:
            logger.info("Successfully connected to MQTT broker %s:%d (%s)",
                        self.config.broker_host, self.config.broker_port, self.config.device_id or "default")
            self._state = ConnectionState.CONNECTED
            self._last_connected_time = time.time()
            self._disconnected_start_time = None
            self._outage_warning_triggered = False
            self._current_backoff = self.config.backoff_initial_sec

            if self.config.device_id:
                self.publish_heartbeat()

            # Flush queued buffer messages in FIFO order
            self._flush_buffer()
        else:
            logger.warning("MQTT connection refused with result code: %d", rc)
            self._state = ConnectionState.DISCONNECTED

    def _on_disconnect(self, client: mqtt.Client, userdata: Any, rc: int) -> None:
        logger.warning("Disconnected from MQTT broker (rc=%d). Entering DEGRADED_BUFFERING state.", rc)
        self._state = ConnectionState.DEGRADED_BUFFERING
        if self._disconnected_start_time is None:
            self._disconnected_start_time = time.time()

    @staticmethod
    def _prepare_payload(
        data: Union[InferenceResult, Dict[str, Any], str],
        replayed: bool,
    ) -> str:
        """Normalizes payload and stamps published_at + replayed flags when JSON-structured."""
        now_iso = datetime.now(timezone.utc).isoformat()
        if isinstance(data, InferenceResult):
            payload_dict = data.to_telemetry_payload(published_at=now_iso, replayed=replayed)
            return json.dumps(payload_dict)
        if isinstance(data, dict):
            payload_copy = dict(data)
            payload_copy["published_at"] = now_iso
            payload_copy["replayed"] = bool(replayed)
            return json.dumps(payload_copy)
        if isinstance(data, str):
            try:
                parsed = json.loads(data)
                if isinstance(parsed, dict):
                    parsed["published_at"] = now_iso
                    parsed["replayed"] = bool(replayed)
                    return json.dumps(parsed)
            except Exception:
                pass
            return data
        return json.dumps({"data": str(data), "published_at": now_iso, "replayed": bool(replayed)})

    def publish(
        self,
        data: Union[InferenceResult, Dict[str, Any], str],
        topic: Optional[str] = None,
    ) -> bool:
        """Publishes a telemetry payload or queues it in the buffer if offline."""
        target_topic = topic or self.config.topic

        # Check for sustained network outage warning condition (>= 60s)
        self._check_outage_warning()

        # If connected and not paused, attempt immediate network dispatch
        if not self._network_paused and self._state == ConnectionState.CONNECTED:
            payload_str = self._prepare_payload(data, replayed=False)
            try:
                info = self._client.publish(target_topic, payload_str, qos=self.config.qos)
                if info.rc == mqtt.MQTT_ERR_SUCCESS:
                    self._total_published += 1
                    return True
                logger.debug("Client.publish failed with rc=%d. Enqueueing to buffer.", info.rc)
            except Exception as e:
                logger.debug("Exception during publish: %s. Enqueueing to buffer.", e)

        # Disconnected or failed publish: Buffer raw payload for replay on reconnect
        raw_str = json.dumps(data.to_telemetry_payload()) if isinstance(data, InferenceResult) else (
            json.dumps(data) if isinstance(data, dict) else str(data)
        )
        return self._enqueue_message(target_topic, raw_str)

    def _enqueue_message(self, topic: str, payload_str: str) -> bool:
        """Appends message to the thread-safe circular buffer."""
        with self._buffer_lock:
            if len(self._buffer) >= self.config.buffer_capacity:
                self._total_dropped += 1
                if self.config.overflow_policy == BufferOverflowPolicy.DROP_NEWEST:
                    logger.warning(
                        "Telemetry buffer full (%d). Policy DROP_NEWEST: discarded incoming message.",
                        self.config.buffer_capacity,
                    )
                    return False

            self._buffer.append({"topic": topic, "payload": payload_str, "enqueued_at": time.time()})
            self._total_buffered += 1

        if self._state != ConnectionState.DEGRADED_BUFFERING:
            self._state = ConnectionState.DEGRADED_BUFFERING

        return True

    def _flush_buffer(self) -> int:
        """Flushes buffered messages to broker upon reconnection with replayed=True."""
        flushed_count = 0
        with self._buffer_lock:
            while self._buffer and not self._stop_event.is_set() and not self._network_paused:
                item = self._buffer.popleft()
                replay_payload = self._prepare_payload(item["payload"], replayed=True)
                try:
                    info = self._client.publish(item["topic"], replay_payload, qos=self.config.qos)
                    if info.rc == mqtt.MQTT_ERR_SUCCESS:
                        flushed_count += 1
                        self._total_published += 1
                    else:
                        self._buffer.appendleft(item)
                        break
                except Exception:
                    self._buffer.appendleft(item)
                    break

        if flushed_count > 0:
            logger.info("Flushed %d buffered telemetry messages (replayed=True).", flushed_count)
        return flushed_count

    def _check_outage_warning(self) -> None:
        """Checks if sustained disconnection >= 60 seconds and triggers explicit alert."""
        if self._state in (ConnectionState.DISCONNECTED, ConnectionState.DEGRADED_BUFFERING):
            duration = self.outage_duration_sec
            if duration >= self.config.failure_warning_threshold_sec and not self._outage_warning_triggered:
                self._outage_warning_triggered = True
                msg = (
                    f"CRITICAL TELEMETRY ALERT: Sustained MQTT disconnection for {duration:.1f}s "
                    f"(>= {self.config.failure_warning_threshold_sec}s threshold). "
                    f"Buffer holds {self.buffer_size}/{self.config.buffer_capacity} messages."
                )
                logger.error(msg)
                if self.on_outage_warning_callback:
                    try:
                        self.on_outage_warning_callback(duration)
                    except Exception as e:
                        logger.error("Error invoking outage warning callback: %s", e)

    def _reconnection_loop(self) -> None:
        """Background worker handling exponential backoff reconnection with jitter."""
        while not self._stop_event.is_set():
            if not self._network_paused and self._state in (ConnectionState.DISCONNECTED, ConnectionState.DEGRADED_BUFFERING):
                self._check_outage_warning()
                success = self._trigger_connect()
                if success:
                    self._current_backoff = self.config.backoff_initial_sec
                else:
                    jitter = random.uniform(-self.config.backoff_jitter, self.config.backoff_jitter)
                    sleep_time = min(self.config.backoff_max_sec, self._current_backoff * (1.0 + jitter))
                    self._current_backoff = min(self.config.backoff_max_sec, self._current_backoff * self.config.backoff_factor)
                    time.sleep(max(0.5, sleep_time))
            else:
                time.sleep(1.0)

    def get_metrics(self) -> Dict[str, Any]:
        """Returns comprehensive telemetry health and buffer statistics."""
        return {
            "device_id": self.config.device_id,
            "connection_state": self._state.value,
            "broker": f"{self.config.broker_host}:{self.config.broker_port}",
            "topic": self.config.topic,
            "status_topic": self.status_topic,
            "buffer_capacity": self.config.buffer_capacity,
            "current_buffer_size": self.buffer_size,
            "total_published": self._total_published,
            "total_buffered": self._total_buffered,
            "total_dropped": self._total_dropped,
            "outage_duration_sec": round(self.outage_duration_sec, 2),
            "outage_warning_active": self._outage_warning_triggered,
        }

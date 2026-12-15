"""Unit and chaos tests for MQTT Telemetry Publisher (Milestone B9 / REQ-09, REQ-10)."""

import json
import time
import pytest

from src.inference.schema import BoundingBox, Detection, InferenceResult
from src.telemetry.mqtt_publisher import (
    BufferOverflowPolicy,
    ConnectionState,
    MQTTTelemetryPublisher,
    TelemetryConfig,
)


def test_telemetry_payload_schema_compliance():
    box = BoundingBox(x_min=0.1, y_min=0.2, x_max=0.8, y_max=0.9)
    det = Detection(
        box=box,
        confidence=0.95,
        local_class_id=0,
        local_class_name="cargo_ship",
        global_class_id=2,
        global_class_name="cargo_ship",
    )
    result = InferenceResult(
        frame_id="frame_test_001",
        domain="ships",
        model_name="ships_yolo26n",
        model_version="1.0.0",
        inference_time_ms=45.2,
        detections=[det],
    )

    payload = result.to_telemetry_payload()
    assert payload["frame_id"] == "frame_test_001"
    assert payload["domain"] == "ships"
    assert payload["latency_ms"] == 45.2
    assert payload["global_class_ids"] == [2]
    assert payload["class_labels"] == ["cargo_ship"]
    assert payload["confidence_scores"] == [0.95]
    assert len(payload["bounding_boxes"]) == 1


def test_buffer_capacity_and_overflow_policy():
    """Chaos test: Publish 1,200 messages into a 1,000-capacity buffer while offline."""
    config = TelemetryConfig(
        broker_host="nonexistent.broker.local",
        buffer_capacity=1000,
        overflow_policy=BufferOverflowPolicy.DROP_OLDEST,
    )
    publisher = MQTTTelemetryPublisher(config=config)

    # Publish 1,200 messages while offline
    for i in range(1200):
        data = {"frame_id": f"frame_{i}", "val": i}
        success = publisher.publish(data)
        assert success is True

    metrics = publisher.get_metrics()
    assert metrics["current_buffer_size"] == 1000
    assert metrics["total_buffered"] == 1200
    assert metrics["total_dropped"] == 200
    assert metrics["connection_state"] == ConnectionState.DEGRADED_BUFFERING.value


def test_buffer_drop_newest_policy():
    config = TelemetryConfig(
        broker_host="nonexistent.broker.local",
        buffer_capacity=50,
        overflow_policy=BufferOverflowPolicy.DROP_NEWEST,
    )
    publisher = MQTTTelemetryPublisher(config=config)

    for i in range(50):
        assert publisher.publish({"id": i}) is True

    # 51st message must be rejected/dropped under DROP_NEWEST
    assert publisher.publish({"id": 50}) is False
    assert publisher.buffer_size == 50
    assert publisher.get_metrics()["total_dropped"] == 1


def test_sustained_outage_warning_trigger():
    warning_received = []

    def on_warning(duration: float):
        warning_received.append(duration)

    config = TelemetryConfig(
        failure_warning_threshold_sec=0.1,  # Fast trigger for test
    )
    publisher = MQTTTelemetryPublisher(config=config, on_outage_warning_callback=on_warning)

    # Fast forward disconnected start time to simulate > 0.1s outage
    publisher._disconnected_start_time = time.time() - 0.5
    publisher.publish({"test": 1})

    assert len(warning_received) == 1
    assert warning_received[0] >= 0.1
    assert publisher.get_metrics()["outage_warning_active"] is True


def test_v11_payload_fields_and_timings():
    box = BoundingBox(x_min=0.1, y_min=0.2, x_max=0.6, y_max=0.7)
    det = Detection(
        box=box,
        confidence=0.72,
        local_class_id=0,
        local_class_name="healthy_crop",
        global_class_id=0,
        global_class_name="healthy_crop",
    )
    result = InferenceResult(
        frame_id="frame_edge-agri-01_000001",
        domain="agriculture",
        model_name="agriculture_yolov8n",
        model_version="1.0.0",
        inference_time_ms=15.0,
        preprocess_time_ms=2.5,
        postprocess_time_ms=1.5,
        detections=[det],
        metadata={"orig_dimensions": [512, 512]},
    )

    payload = result.to_telemetry_payload(
        device_id="edge-agri-01",
        seq=7,
        runtime="pytorch",
        location={"lat": 18.5204, "lng": 73.8567, "source": "simulated"},
        fps=1.0,
        device_metrics={"cpu_percent": 20.0, "mem_mb": 256.0, "buffer_size": 0, "connection_state": "CONNECTED"},
    )
    assert payload["schema_version"] == "1.1"
    assert payload["device_id"] == "edge-agri-01"
    assert payload["seq"] == 7
    assert payload["replayed"] is False
    assert payload["runtime"] == "pytorch"
    assert payload["image_width"] == 512
    assert payload["image_height"] == 512
    assert payload["preprocess_ms"] == 2.5
    assert payload["postprocess_ms"] == 1.5
    assert payload["total_latency_ms"] == 19.0
    assert payload["location"]["source"] == "simulated"
    assert "published_at" in payload
    assert payload["device_metrics"]["connection_state"] == "CONNECTED"


def test_prepare_payload_marks_replayed_on_flush():
    raw = json.dumps({"frame_id": "f1", "seq": 1, "replayed": False})
    live_str = MQTTTelemetryPublisher._prepare_payload(raw, replayed=False)
    replay_str = MQTTTelemetryPublisher._prepare_payload(raw, replayed=True)

    live = json.loads(live_str)
    replay = json.loads(replay_str)
    assert live["replayed"] is False
    assert replay["replayed"] is True
    assert "published_at" in replay


def test_heartbeat_and_will_topic_for_device():
    cfg = TelemetryConfig(device_id="edge-ships-01")
    pub = MQTTTelemetryPublisher(config=cfg)
    pub.update_fps(4.8)
    hb = pub.build_heartbeat_payload()
    assert pub.status_topic.endswith("/status/edge-ships-01")
    assert hb["device_id"] == "edge-ships-01"
    assert hb["status"] == "online"
    assert hb["fps"] == 4.8
    assert "uptime_s" in hb


def test_devices_yaml_and_fixture_sample():
    from pathlib import Path
    import yaml

    cfg = yaml.safe_load(Path("configs/devices.yaml").read_text(encoding="utf-8"))
    devices = cfg["devices"]
    assert len(devices) >= 6
    domains = {d["domain"] for d in devices}
    assert domains == {"agriculture", "ships", "space_electronics"}

    fixture_lines = Path("fixtures/telemetry_sample.jsonl").read_text(encoding="utf-8").splitlines()
    assert len(fixture_lines) >= 1000
    parsed = [json.loads(line) for line in fixture_lines]
    assert any(p["replayed"] is True for p in parsed)
    assert any(len(p["bounding_boxes"]) == 0 for p in parsed)
    assert any(c < 0.5 for p in parsed for c in p["confidence_scores"])

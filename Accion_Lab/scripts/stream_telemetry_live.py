"""Continuous Real-Time Multi-Device Edge Inference & MQTT Telemetry Emitter (v1.1).

Simulates 9 edge cameras across Agriculture, Ships, and Space Electronics (from configs/devices.yaml),
executing YOLO/PyTorch inference (real mode) or realistic scenario simulation (mock mode),
and publishing canonical v1.1 telemetry + 5s heartbeats + LWT over MQTT to Team 5C.
"""

from __future__ import annotations

import argparse
import base64
from collections import deque
from dataclasses import dataclass, field
from datetime import datetime, timezone
import io
import os
from pathlib import Path
import random
import sys
import time
from typing import Any, Deque, Dict, List, Optional, Tuple

from PIL import Image
import psutil
import yaml

# Ensure project root is in sys.path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from src.inference.router import UnifiedInferenceRouter
from src.inference.schema import BoundingBox, Detection, Domain, InferenceRequest, InferenceResult
from src.telemetry.mqtt_publisher import DEFAULT_TOPIC_PREFIX, MQTTTelemetryPublisher, TelemetryConfig


DOMAIN_CLASSES: Dict[str, List[Tuple[int, str, int, str]]] = {
    # (local_id, local_name, global_id, global_name)
    "agriculture": [
        (0, "healthy_crop", 0, "healthy_crop"),
        (1, "dead_crop", 1, "dead_crop"),
    ],
    "ships": [
        (0, "cargo_ship", 2, "cargo_ship"),
        (1, "passenger_ship", 3, "passenger_ship"),
    ],
    "space_electronics": [
        (0, "open", 4, "open"),
        (1, "short", 5, "short"),
    ],
}


@dataclass
class DeviceState:
    device_id: str
    domain: str
    model_name: str
    lat: float
    lng: float
    source: str
    moving: bool
    image_source: Path
    images: List[Path] = field(default_factory=list)
    img_cursor: int = 0
    seq: int = 0
    frame_times: Deque[float] = field(default_factory=lambda: deque(maxlen=10))
    publisher: Optional[MQTTTelemetryPublisher] = None
    next_emit_at: float = 0.0
    in_dropout: bool = False

    def next_image(self) -> Optional[Path]:
        if not self.images:
            return None
        p = self.images[self.img_cursor % len(self.images)]
        self.img_cursor += 1
        return p

    def step_location(self) -> Dict[str, Any]:
        if self.moving:
            self.lat = max(-90.0, min(90.0, self.lat + random.uniform(-0.0005, 0.0005)))
            self.lng = max(-180.0, min(180.0, self.lng + random.uniform(-0.0005, 0.0005)))
        return {"lat": round(self.lat, 6), "lng": round(self.lng, 6), "source": self.source}

    def record_frame_and_fps(self, now: float) -> float:
        self.frame_times.append(now)
        if len(self.frame_times) < 2:
            return 0.0
        span = self.frame_times[-1] - self.frame_times[0]
        if span <= 0:
            return 0.0
        return round((len(self.frame_times) - 1) / span, 2)


def load_devices_config(config_path: Path) -> Tuple[Dict[str, Any], List[DeviceState]]:
    with open(config_path, "r", encoding="utf-8") as f:
        cfg = yaml.safe_load(f)
    broker_cfg = cfg.get("broker", {})
    devices: List[DeviceState] = []
    exts = {".jpg", ".jpeg", ".png", ".bmp"}
    for item in cfg.get("devices", []):
        src_dir = Path(item["image_source"])
        imgs: List[Path] = []
        if src_dir.exists():
            imgs = sorted(p for p in src_dir.iterdir() if p.is_file() and p.suffix.lower() in exts)[:25]
        loc = item.get("location", {})
        devices.append(
            DeviceState(
                device_id=item["device_id"],
                domain=item["domain"],
                model_name=item["model_name"],
                lat=float(loc.get("lat", 0.0)),
                lng=float(loc.get("lng", 0.0)),
                source=str(loc.get("source", "simulated")),
                moving=bool(item.get("moving", False)),
                image_source=src_dir,
                images=imgs,
            )
        )
    return broker_cfg, devices


def encode_thumbnail_jpeg_b64(
    img_path: Optional[Path],
    max_side: int = 320,
    max_bytes: int = 25000,
) -> Tuple[Optional[str], int, int]:
    """Reads image dimensions and produces a <=320px, <=25KB base64 JPEG thumbnail."""
    if img_path is None or not img_path.exists():
        return None, 640, 640
    try:
        with Image.open(img_path) as im:
            orig_w, orig_h = im.size
            rgb = im.convert("RGB")
            rgb.thumbnail((max_side, max_side), Image.Resampling.LANCZOS)
            for quality in (70, 55, 40, 30):
                buf = io.BytesIO()
                rgb.save(buf, format="JPEG", quality=quality, optimize=True)
                raw = buf.getvalue()
                if len(raw) <= max_bytes or quality == 30:
                    return base64.b64encode(raw).decode("ascii"), orig_w, orig_h
    except Exception:
        return None, 640, 640
    return None, 640, 640


def build_mock_inference_result(
    dev: DeviceState,
    frame_id: str,
    img_w: int,
    img_h: int,
    rng: random.Random,
    low_fps_mode: bool = False,
) -> InferenceResult:
    """Generates a realistic InferenceResult (0-4 detections, ~18% empty, 0.30-0.99 conf)."""
    is_empty = rng.random() < 0.18
    detections: List[Detection] = []
    if not is_empty:
        num_dets = rng.randint(1, 4)
        cls_choices = DOMAIN_CLASSES[dev.domain]
        for _ in range(num_dets):
            local_id, local_name, global_id, global_name = rng.choice(cls_choices)
            conf = round(rng.uniform(0.30, 0.99), 4)
            if dev.domain == "space_electronics" and rng.random() < 0.6:
                # Whole-image pseudo-box to exercise Team 5C alert-badge path
                box = BoundingBox(x_min=0.0, y_min=0.0, x_max=1.0, y_max=1.0)
            else:
                x1 = round(rng.uniform(0.05, 0.55), 4)
                y1 = round(rng.uniform(0.05, 0.55), 4)
                x2 = round(min(0.98, x1 + rng.uniform(0.12, 0.40)), 4)
                y2 = round(min(0.98, y1 + rng.uniform(0.12, 0.40)), 4)
                box = BoundingBox(x_min=x1, y_min=y1, x_max=x2, y_max=y2)
            detections.append(
                Detection(
                    box=box,
                    confidence=conf,
                    local_class_id=local_id,
                    local_class_name=local_name,
                    global_class_id=global_id,
                    global_class_name=global_name,
                )
            )

    inf_ms = rng.uniform(95.0, 145.0) if low_fps_mode else rng.uniform(14.0, 48.0)
    prep_ms = rng.uniform(1.8, 4.5)
    post_ms = rng.uniform(1.1, 3.2)
    return InferenceResult(
        frame_id=frame_id,
        timestamp=datetime.now(timezone.utc).isoformat(),
        domain=dev.domain,
        model_name=dev.model_name,
        model_version="1.0.0",
        inference_time_ms=round(inf_ms, 2),
        preprocess_time_ms=round(prep_ms, 2),
        postprocess_time_ms=round(post_ms, 2),
        detections=detections,
        metadata={"orig_dimensions": [img_w, img_h]},
    )


def get_process_metrics(pub: MQTTTelemetryPublisher) -> Dict[str, Any]:
    proc = psutil.Process(os.getpid())
    mem_mb = round(proc.memory_info().rss / (1024 * 1024), 1)
    cpu_pct = round(psutil.cpu_percent(interval=None), 1)
    m = pub.get_metrics()
    return {
        "cpu_percent": cpu_pct,
        "mem_mb": mem_mb,
        "buffer_size": m["current_buffer_size"],
        "connection_state": m["connection_state"],
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Team 5B Live Multi-Device MQTT Telemetry Emitter (v1.1)")
    parser.add_argument("--devices-config", type=str, default="configs/devices.yaml", help="Path to devices YAML")
    parser.add_argument("--broker", type=str, default=None, help="Override MQTT broker host")
    parser.add_argument("--port", type=int, default=None, help="Override MQTT broker TCP port")
    parser.add_argument("--prefix", type=str, default=None, help="Override MQTT topic prefix")
    parser.add_argument("--fps", type=float, default=1.0, help="Target emission rate PER DEVICE in FPS (default: 1.0)")
    parser.add_argument("--max-frames", type=int, default=0, help="Max total frames across all devices (0 = infinite)")
    parser.add_argument("--mode", type=str, choices=["auto", "real", "mock"], default="auto", help="Execution mode")
    parser.add_argument(
        "--scenario",
        type=str,
        choices=["normal", "burst", "dropout", "lowfps", "mixed"],
        default="mixed",
        help="Mock scenario profile (default: mixed)",
    )
    parser.add_argument("--no-thumbnails", action="store_true", help="Disable JPEG thumbnail attachment")
    parser.add_argument("--tls", action="store_true", default=os.environ.get("MQTT_TLS", "").lower() in ("1", "true", "yes"),
                        help="Connect over TLS with certificate verification (default port 8883). Also MQTT_TLS=1")
    parser.add_argument("--ca-certs", type=str, default=os.environ.get("MQTT_CA_CERTS") or None,
                        help="CA bundle for broker certificate verification (default: system trust store)")
    args = parser.parse_args()

    broker_cfg, devices = load_devices_config(Path(args.devices_config))
    broker_host = args.broker or broker_cfg.get("host", "broker.hivemq.com")
    broker_port = args.port or (8883 if args.tls else int(broker_cfg.get("tcp_port", 1883)))
    topic_prefix = (args.prefix or broker_cfg.get("topic_prefix", DEFAULT_TOPIC_PREFIX)).rstrip("/")
    inference_topic = f"{topic_prefix}/inference"
    status_prefix = f"{topic_prefix}/status"

    use_mock = args.mode == "mock"
    if args.mode == "auto":
        required_ckpts = [
            Path("checkpoints/Agriculture_bestweight.pt"),
            Path("checkpoints/best.pt"),
            Path("checkpoints/space_electronics.pt"),
        ]
        if not all(p.exists() for p in required_ckpts):
            use_mock = True
            print("[INFO] Model checkpoints not found in checkpoints/. Defaulting to MOCK mode.")

    print("=" * 84)
    print("TEAM 5B: MULTI-DEVICE EDGE INFERENCE & MQTT TELEMETRY EMITTER (SCHEMA v1.1)")
    print("=" * 84)
    print(f"  Broker:          {broker_host}:{broker_port} (TLS: {'on' if args.tls else 'OFF'})")
    print(f"  Inference Topic: {inference_topic}")
    print(f"  Status Topic:    {status_prefix}/<device_id>")
    print(f"  Devices:         {len(devices)} simulated edge nodes")
    print(f"  Target Rate:     {args.fps} FPS per device")
    print(f"  Mode:            {'MOCK (' + args.scenario + ')' if use_mock else 'REAL (PyTorch YOLO)'}")
    print("=" * 84)

    router: Optional[UnifiedInferenceRouter] = None
    if not use_mock:
        try:
            router = UnifiedInferenceRouter(lazy_load=False, device="cpu")
        except Exception as e:
            print(f"[WARNING] Could not load model adapters ({e}). Falling back to MOCK mode.")
            use_mock = True

    if not use_mock and all(len(d.images) == 0 for d in devices):
        print("[WARNING] No test images found in Synthline/. Falling back to MOCK mode.")
        use_mock = True

    # Initialize one dedicated MQTT connection per device_id for independent LWT & heartbeat
    for dev in devices:
        cfg = TelemetryConfig(
            broker_host=broker_host,
            broker_port=broker_port,
            topic=inference_topic,
            status_topic_prefix=status_prefix,
            device_id=dev.device_id,
            qos=1,
            heartbeat_interval_sec=5.0,
            enable_heartbeat=True,
            tls_enabled=args.tls,
            tls_ca_certs=args.ca_certs,
            username=os.environ.get("MQTT_USERNAME") or None,
            password=os.environ.get("MQTT_PASSWORD") or None,
        )
        dev.publisher = MQTTTelemetryPublisher(cfg)
        dev.publisher.start()

    time.sleep(1.5)  # Allow initial MQTT handshakes
    psutil.cpu_percent(interval=None)  # Prime psutil non-blocking counter

    rng = random.Random()
    base_interval = 1.0 / max(0.1, args.fps)
    start_ts = time.time()
    now = start_ts
    for idx, dev in enumerate(devices):
        # Stagger initial emit times slightly for smooth round-robin interleaving
        dev.next_emit_at = now + (idx * (base_interval / max(1, len(devices))))

    emitted_total = 0
    dropout_dev = devices[min(4, len(devices) - 1)]  # edge-ships-02
    lowfps_dev = devices[min(1, len(devices) - 1)]   # edge-agri-02
    burst_dev = devices[0]                           # edge-agri-01

    try:
        while True:
            now = time.time()
            elapsed_run = now - start_ts

            # Handle mock dropout scenario (~60s outage starting at t=20s in mixed, or t=5s in dropout)
            if use_mock and args.scenario in ("dropout", "mixed"):
                drop_start = 5.0 if args.scenario == "dropout" else 20.0
                drop_end = drop_start + 60.0
                if drop_start <= elapsed_run < drop_end and not dropout_dev.in_dropout:
                    dropout_dev.in_dropout = True
                    dropout_dev.publisher.pause_network()
                    print(f"[SCENARIO] {dropout_dev.device_id} entering simulated 60s network dropout (buffering)...")
                elif elapsed_run >= drop_end and dropout_dev.in_dropout:
                    dropout_dev.in_dropout = False
                    dropout_dev.publisher.resume_network()
                    print(f"[SCENARIO] {dropout_dev.device_id} reconnected — flushing buffer with replayed=true.")

            # Round-robin check across all devices
            for dev in devices:
                if now < dev.next_emit_at:
                    continue

                # Determine per-device interval for current tick
                dev_interval = base_interval
                is_lowfps = False
                if use_mock:
                    if args.scenario == "burst" or (args.scenario == "mixed" and 10.0 <= elapsed_run % 90.0 < 15.0):
                        if dev is burst_dev:
                            dev_interval = 0.25  # ~20 frames in 5s
                    if args.scenario == "lowfps" or (args.scenario == "mixed" and 35.0 <= elapsed_run % 90.0 < 65.0):
                        if dev is lowfps_dev:
                            dev_interval = max(base_interval, 2.5)  # Slow low-fps stretch
                            is_lowfps = True

                dev.next_emit_at = now + dev_interval
                dev.seq += 1
                emitted_total += 1
                frame_id = f"frame_{dev.device_id}_{dev.seq:06d}"

                img_path = dev.next_image()
                thumb_b64: Optional[str] = None
                img_w, img_h = (512, 512) if dev.domain == "agriculture" else (640, 640)
                if not args.no_thumbnails and img_path is not None:
                    thumb_b64, img_w, img_h = encode_thumbnail_jpeg_b64(img_path)
                elif img_path is not None and img_path.exists():
                    try:
                        with Image.open(img_path) as im:
                            img_w, img_h = im.size
                    except Exception:
                        pass

                if use_mock or router is None:
                    result = build_mock_inference_result(dev, frame_id, img_w, img_h, rng, low_fps_mode=is_lowfps)
                    runtime_name = "pytorch"
                else:
                    req = InferenceRequest(
                        image=str(img_path),
                        domain=Domain(dev.domain),
                        frame_id=frame_id,
                        confidence_threshold=0.25,
                    )
                    result = router.predict(req)
                    runtime_name = "pytorch"

                rolling_fps = dev.record_frame_and_fps(now)
                dev.publisher.update_fps(rolling_fps)
                loc = dev.step_location()
                dev_metrics = get_process_metrics(dev.publisher)

                payload = result.to_telemetry_payload(
                    device_id=dev.device_id,
                    seq=dev.seq,
                    schema_version="1.1",
                    replayed=False,
                    runtime=runtime_name,
                    location=loc,
                    fps=rolling_fps,
                    image_width=img_w,
                    image_height=img_h,
                    frame_thumbnail_jpeg_b64=thumb_b64,
                    device_metrics=dev_metrics,
                )

                dev.publisher.publish(payload)
                pub_state = dev.publisher.state.value
                print(
                    f"[{datetime.now().strftime('%H:%M:%S')}] #{emitted_total:04d} "
                    f"| {dev.device_id:<14} | seq={dev.seq:<4} | fps={rolling_fps:4.1f} "
                    f"| dets={len(payload['bounding_boxes'])} | {pub_state}"
                )

                if args.max_frames > 0 and emitted_total >= args.max_frames:
                    print(f"\nReached max frames limit ({args.max_frames}). Stopping cleanly...")
                    return

            time.sleep(0.02)

    except KeyboardInterrupt:
        print("\nInterrupted by user. Publishing graceful offline shutdowns...")
    finally:
        for dev in devices:
            if dev.publisher is not None:
                dev.publisher.stop()
        print("All devices shut down cleanly.")


if __name__ == "__main__":
    main()

# Team 5B -> Team 5C Edge Telemetry Contract (v1.1)

**Status:** Frozen Candidate (v1.1)  
**Broker Host:** `broker.hivemq.com`  
**Publisher Transport:** MQTT over TCP, Port `1883` (non-TLS, no credentials)  
**Dashboard Transport:** `wss://broker.hivemq.com:8884/mqtt` (WSS/TLS, path `/mqtt`, no credentials)  
**QoS:** `1` for both inference and status topics  
**Topic Prefix:** `accionlab/team5b/f6c42d8a91b73e50`  

---

## 1. Topics

| Purpose | Topic | Retained | Frequency |
|---|---|---:|---|
| **Inference Telemetry** | `accionlab/team5b/f6c42d8a91b73e50/inference` | `false` | Per frame (per-device `--fps`) |
| **Device Status / Heartbeat** | `accionlab/team5b/f6c42d8a91b73e50/status/<device_id>` | `true` | Every `5s` + LWT / shutdown |

---

## 2. Inference Payload Schema (`<prefix>/inference`)

| Field | Type | Required | Units / Range / Constraints |
|---|---|---:|---|
| `schema_version` | `string` | Yes | Fixed `"1.1"` |
| `device_id` | `string` | Yes | Stable unique ID from `configs/devices.yaml` (e.g. `"edge-ships-01"`) |
| `seq` | `integer` | Yes | Monotonic counter per `device_id`, starting at `1` |
| `frame_id` | `string` | Yes | Unique per device |
| `timestamp` | `string` | Yes | ISO-8601 UTC tz-aware capture/inference timestamp |
| `published_at` | `string` | Yes | ISO-8601 UTC tz-aware publish/flush timestamp |
| `replayed` | `boolean` | Yes | `false` for live frames; `true` when flushed from ring buffer after outage |
| `domain` | `string` | Yes | `"agriculture"` \| `"ships"` \| `"space_electronics"` |
| `model_name` | `string` | Yes | Domain model identifier |
| `model_version` | `string` | Yes | Semantic version (e.g. `"1.0.0"`) |
| `runtime` | `string` | Yes | `"pytorch"` \| `"onnxruntime-cpu"` \| `"tensorrt"` *(live host emits `"pytorch"` / `"onnxruntime-cpu"`; `"tensorrt"` is documented only)* |
| `location` | `object` | Yes | `{"lat": [-90, 90], "lng": [-180, 180], "source": "simulated" \| "gps"}` |
| `image_width` | `integer` | Yes | Original frame width in pixels (`> 0`) |
| `image_height` | `integer` | Yes | Original frame height in pixels (`> 0`) |
| `fps` | `number` | Yes | Measured rolling FPS over last 10 frames per device (`>= 0.0`) |
| `latency_ms` | `number` | Yes | **Model forward-pass time only** in milliseconds (`>= 0.0`) |
| `preprocess_ms` | `number` | Yes | Image preprocessing time in milliseconds (`>= 0.0`) |
| `postprocess_ms` | `number` | Yes | NMS and box normalization time in milliseconds (`>= 0.0`) |
| `total_latency_ms` | `number` | Yes | `preprocess_ms + latency_ms + postprocess_ms` in milliseconds (`>= 0.0`) |
| `bounding_boxes` | `array` | Yes | List of `[x_min, y_min, x_max, y_max]` normalized `[0.0, 1.0]` (`[]` if 0 detections) |
| `class_labels` | `array[string]` | Yes | Equal length to `bounding_boxes`; canonical global names |
| `global_class_ids` | `array[integer]` | Yes | Equal length to `bounding_boxes`; integers `0..5` |
| `confidence_scores` | `array[number]` | Yes | Equal length to `bounding_boxes`; floats in `[0.0, 1.0]` |
| `pseudo_box_flags` | `array[boolean]` | Yes | Equal length to `bounding_boxes`; `true` = whole-image classification |
| `frame_thumbnail_jpeg_b64` | `string` | **Optional** | Base64 JPEG (long side `<= 320px`, `<= ~25KB`). Omitted if source image unavailable |
| `device_metrics` | `object` | Yes | `{"cpu_percent": float, "mem_mb": float, "buffer_size": int, "connection_state": string}` |

### Global Class Taxonomy (`0..5`)
* `0`: `healthy_crop` (`agriculture`)
* `1`: `dead_crop` (`agriculture`)
* `2`: `cargo_ship` (`ships`)
* `3`: `passenger_ship` (`ships`)
* `4`: `open` (`space_electronics`)
* `5`: `short` (`space_electronics`)

---

## 3. Device Status / Heartbeat Payload (`<prefix>/status/<device_id>`)

**Online Heartbeat (every 5s, QoS 1, retained):**
```json
{
  "device_id": "edge-ships-01",
  "status": "online",
  "timestamp": "2026-12-15T10:00:00+00:00",
  "fps": 1.0,
  "uptime_s": 380,
  "buffer_size": 0,
  "total_dropped": 0,
  "connection_state": "CONNECTED"
}
```

**Offline LWT / Shutdown (QoS 1, retained):**
```json
{
  "device_id": "edge-ships-01",
  "status": "offline",
  "reason": "unexpected_disconnect"
}
```
(`reason` is `"unexpected_disconnect"` on MQTT Last Will or `"shutdown"` on graceful `stop()`.)

---

## 4. Exact Emitter & Receiver Commands

### Mock Mode (Default `mixed` scenario)
```bash
python scripts/stream_telemetry_live.py --mode mock --scenario mixed --fps 1.0
```
*(Available scenarios: `normal`, `burst`, `dropout`, `lowfps`, `mixed`.)*

### Real Inference Mode (PyTorch YOLOv8/YOLO26 + `Synthline/` test splits)
```bash
python scripts/stream_telemetry_live.py --mode real --fps 1.0
```

### Reference Receiver
```bash
python scripts/receive_telemetry_5c.py
```

# Team 5B -> Team 5C integration notes

## Verified from the supplied Team 5B repository ZIP

The checked-in `scripts/stream_telemetry_live.py` is authoritative for runnable CLI arguments:

- MQTT TCP broker: `broker.hivemq.com:1883`
- Default publish topic: `telemetry/edge/team5b/inference`
- CLI rate flag: `--fps` (not `--interval`)
- Mock mode: `--mode mock`
- The `--topic` argument can override the topic.

The handoff message separately mentions `edge/telemetry/#` and browser WebSocket port `8000`, path `/mqtt`. Since the written handoff and repository disagree about the topic, this dashboard subscribes to the repository topic plus a wildcard covering the handoff topic:

- `telemetry/edge/team5b/inference` (the actual emitter default)
- `edge/telemetry/#` (wildcard covering the topic named in the handoff)

Browser endpoint default:

- `wss://broker.hivemq.com:8884/mqtt`

The TCP port 1883 is for the Python publisher and is not directly usable by browser JavaScript. The browser dashboard uses MQTT-over-WebSocket.

## Run the end-to-end mock stream

Terminal 1 (Team 5B repository):

```powershell
python -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r requirements.txt
python scripts/stream_telemetry_live.py --mode mock --fps 1.0
```

Do not use `--interval`: the supplied Python script does not define that argument. It defines `--fps`; `--fps 1.0` emits approximately one frame per second per scenario (six mock scenarios per cycle).

Terminal 2 (Team 5C dashboard):

```powershell
npm install
npm run dev
```

Open `http://localhost:3000`. The MQTT connection indicator should turn connected and devices/detections should appear.

## Environment overrides

Edit `.env.local` and restart Next.js after changing values:

```dotenv
NEXT_PUBLIC_MQTT_BROKER_URL=wss://broker.hivemq.com:8884/mqtt
NEXT_PUBLIC_MQTT_TOPICS=telemetry/edge/team5b/inference,edge/telemetry/#
```

`NEXT_PUBLIC_MQTT_BROKER_URL` is the broker's MQTT-over-WebSocket listener. For a broker on a LAN host, use that listener's URL, e.g. `ws://192.168.1.20:8000/mqtt`. Do not put the TCP port 1883 in the browser URL. If the dashboard is served over HTTPS, the broker must provide WSS; browsers block insecure `ws://` mixed content from HTTPS pages.

## Payload caveats found in the supplied 5B source

1. `InferenceResult.to_telemetry_payload()` does not currently include `device_id`, despite the handoff's sample JSON showing it. The mock emitter also omits it. 5C therefore falls back to one synthetic device ID per domain (`edge-agriculture`, etc.). Add a stable `device_id` field in 5B if physical devices need distinct identities.
2. The payload does not include GPS coordinates. 5C uses clearly labelled illustrative domain locations for the map. These are not real device positions. Add `location: {lat, lng}` to the payload for real geographic visualization.
3. The payload does not include actual FPS. 5C labels its derived `1000 / latency_ms` value as estimated FPS. Add a real `fps` field if actual camera frame rate is required.
4. 5B does not include the source image/frame bytes or a frame URL. 5C can plot normalized boxes on a schematic canvas and render `pseudo_box_flags=true` as image-level alerts, but cannot show the boxes over the actual camera image until a frame source is supplied.
5. The payload timestamp is ISO-8601 in the checked-in code; the adapter converts it to Unix milliseconds.

## What this dashboard build now does

- Connects directly from the browser to the broker over MQTT-over-WebSocket (the only telemetry path).
- Subscribes to both topic names currently found in the 5B handoff/repository.
- Normalizes the actual 5B parallel-array payload into dashboard detections.
- Preserves pseudo-box flags and global class IDs.
- Marks illustrative locations and estimated FPS instead of presenting them as reported telemetry.
- Evaluates each alert rule against that rule's own time window and suppresses repeat alerts for the same rule within 60 seconds.
- Refreshes device online/offline status every two seconds using the configurable timeout (default 15 seconds).
- Persists telemetry history and alert configuration/history in the current browser.
- Supports per-device detection-rate rules and low-confidence detection rules using the minimum confidence observed in the evaluation window.
- Shows hotspot cluster markers/details and falls back to a secondary map tile provider if the primary provider fails.
- Provides alert rule creation, acknowledgment, silence, deletion, filtering, and historical trend charts.

## Retention limitation

Telemetry history, alert rules, and alert history are persisted in browser localStorage across page reloads. Telemetry retention is capped at 10,000 messages and seven days; alert history is capped at 2,000 records. This is per-browser persistence, not centralized multi-user storage. A backend database is required for shared operator history and cross-device durability.

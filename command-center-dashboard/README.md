# Team 5C Command Center Dashboard

A Next.js / React / TypeScript operations dashboard for Team 5B edge inference telemetry.

## Run

```bash
npm ci
npm run dev        # http://localhost:3000
```

Verification:

```bash
npm test           # unit tests (Vitest)
npm run lint       # ESLint
npm run build      # production build (needs internet for Google Fonts)
```

## Configuration

Copy `.env.example` to `.env.local` to override defaults. Restart Next.js after any change; `NEXT_PUBLIC_*` values are read at build time.

| Variable | Default | Purpose |
|---|---|---|
| `NEXT_PUBLIC_MQTT_BROKER_URL` | `wss://broker.hivemq.com:8884/mqtt` | Browser MQTT-over-WebSocket endpoint (must be `ws://` or `wss://`) |
| `NEXT_PUBLIC_MQTT_TOPICS` | `telemetry/edge/team5b/inference,edge/telemetry/#` | Comma-separated topics. Pending 5B confirmation (see TEAM5B_INTEGRATION.md) |

The dashboard uses MQTT only. There is no separate raw WebSocket telemetry path.

## Dashboard capabilities

- MQTT consumer with exponential reconnect backoff, capped at 30 seconds, and a retry button.
- 5B payload normalization (parallel arrays to detections), pseudo-box handling and source-quality labels.
- Device inventory with online/offline state (configurable timeout, 5 to 300 s) and a minimum FPS warning (default 10).
- Aggregation over 1m, 5m, 15m, 1h and 24h, with detection rate and a confidence histogram.
- Leaflet map: device markers, hotspot clusters with details, "Fit devices" control. The map fits to devices once when they first appear and then only when you press Fit, so your zoom and pan are kept. The basemap does not repeat horizontally.
- Alert rules for detection count, per-device detection rate, minimum confidence and per-class count (for example, any `dead_crop` or `short`). Alerts can be acknowledged (recorded against the operator name set in Settings), silenced (15 min to 24 h), filtered and deleted.
- History charts for 1h, 6h, 24h and 7d, with per-device filtering, backed by rollups.

## Data retention (browser-local)

Everything is stored in this browser's localStorage, not a shared database.

- **Raw telemetry**: kept in memory (up to 10,000 messages) for the 1m, 5m and 15m windows. Only the last 15 minutes (up to 3,000 messages) are saved across reloads.
- **Rollups**: per-device totals in 1-minute buckets for 6 hours, then 15-minute buckets for up to 7 days. These back the 1h and 24h aggregates, device 24-hour statistics and the history charts. They survive reloads.
- **Alerts**: up to 2,000 records and all rules.
- Saves are throttled to one every 5 seconds.

Sizes are bounded to fit typical localStorage quotas of about 5 MB. Rule windows of 1 hour or more use rollups. The "lowest confidence" metric is computed from the raw buffer, so after a reload it covers only the last 15 minutes.

## Known upstream limitations

The supplied Team 5B payload does not include a stable `device_id`, GPS coordinates, measured FPS or frame images. The dashboard therefore uses domain-level IDs, labelled illustrative map positions, latency-derived FPS and schematic box overlays until 5B's payload changes land. See the Team 5B request for the full list.

Browser-local storage is not a multi-user database. Centralized retention and shared acknowledgments need a backend service.

## Tests

`tests/unit/` covers backoff, time-window aggregation, the histogram, alert evaluation and silencing, deduplication, acknowledgment, filtering, device status, clustering, the 5B adapter, rollups, and store behaviour (rule deletion, class-count rules, per-device stats, throughput).

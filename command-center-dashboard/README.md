# Team 5C Command Center Dashboard

A Next.js / React / TypeScript operations dashboard for Team 5B edge inference telemetry.

## Run

```powershell
npm install
npm run dev
```

Open `http://localhost:3000`.

## MQTT integration

The browser connects to HiveMQ over secure MQTT-over-WebSocket at `wss://broker.hivemq.com:8884/mqtt` and subscribes to:

- `telemetry/edge/team5b/inference` (the supplied 5B emitter's actual default)
- `edge/telemetry/#` (covers the alternate topic in the 5B handoff)

The supplied `.env.local` preserves this working secure endpoint. Restart Next.js after changing environment values. See [TEAM5B_INTEGRATION.md](./TEAM5B_INTEGRATION.md) for exact 5B run commands and payload details.

## Implemented dashboard capabilities

- MQTT and optional independent WebSocket consumers with exponential reconnect backoff.
- Guarded MQTT client teardown to ignore late errors from intentionally retired clients.
- 5B payload normalization, detection overlays, pseudo-box handling, and explicit source-quality labels.
- Live device inventory, configurable offline timeout and minimum FPS warning threshold.
- Detection aggregation, rate indicator, confidence histogram, and configurable time windows.
- Leaflet device map, hotspot clusters, cluster details, map zoom/fit, and tile-provider fallback.
- Alert rules for aggregate detection count, per-device detection rate, and minimum detection confidence; alert history, notification toast, acknowledgment, silence, filtering, and deletion.
- Detection and confidence trend charts for 1h, 6h, 24h and 7d, with per-device filtering.
- Browser-local persistence for telemetry history, alert rules, and alert records across page reloads.

## Known upstream limitations

The supplied Team 5B payload does not include stable physical `device_id`, GPS coordinates, actual FPS, or source image/frame bytes. The dashboard therefore uses domain-level synthetic IDs, clearly labelled illustrative map positions, latency-derived estimated FPS, and schematic box overlays until 5B supplies those fields. These are not represented as real measurements.

Browser-local persistence is single-browser storage, not a centralized multi-user database. It retains up to 10,000 telemetry messages (up to seven days) and 2,000 alerts/rules. Centralized retention and multi-operator acknowledgments require a backend service.

## Validation note

Source syntax was checked across all TypeScript/TSX files. A full Next.js build, ESLint run, and semantic TypeScript check still need to be run in an environment where `npm ci` can download the locked dependencies. The current build environment could not reach the npm registry, so those checks are not claimed as passed.

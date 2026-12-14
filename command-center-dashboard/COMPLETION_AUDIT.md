# Team 5C mandatory-wave completion audit

This audit follows the original implementation plan and excludes tasks explicitly marked `*` (optional property-based tests).

## Mandatory implementation tasks

| Wave | Task | Deliverable | Status |
|---|---|---|---|
| 0 | 1.1 | Next.js App Router, Tailwind, dependencies, project structure | Implemented |
| 1 | 1.2 | Telemetry, detection, device, alert, aggregation and hotspot models | Implemented |
| 2 | 2.1 | Exponential reconnect backoff capped at 30 seconds | Implemented |
| 2 | 5.3 | Haversine hotspot clustering, centroid, counts, confidence scores and contributing devices | Implemented |
| 3 | 2.3 | MQTT connection, topic subscriptions, parsing, reconnect and status | Implemented; MQTT lifecycle teardown guard retained |
| 3 | 2.4 | Persistent WebSocket consumer with reconnect and status | Implemented; requires a configured upstream WebSocket URL to exercise |
| 3 | 5.1 | Online/offline timeout, configurable FPS warning threshold and status counts | Implemented |
| 4 | 3.1 | Zustand device state, telemetry buffer, status updates and alert evaluation | Implemented |
| 5 | 3.2 | 1m/5m/15m/1h/24h aggregations, detection rate, confidence histogram | Implemented |
| 5 | 4.1 | Threshold comparison and alert generation for count, low confidence and per-device detection rate | Implemented |
| 5 | 4.3 | Acknowledge metadata, silence duration, filtering, counts and rule deletion | Implemented |
| 7 | 7.1 | Navigation, live connection status, unacknowledged alert badge | Implemented |
| 7 | 7.2 | Leaflet map, device markers, hotspot cluster overlays/details, zoom/fit and tile fallback | Implemented; coordinates remain illustrative when absent upstream |
| 7 | 7.3 | Detection box overlay with class/confidence and pseudo-box handling | Implemented on schematic frame; actual source frame is not supplied by 5B |
| 7 | 8.1 | Aggregate statistics, detection rate, time selector and confidence histogram | Implemented |
| 7 | 8.2 | Device list, online/offline summary, FPS/latency, warning, per-device count/confidence and detail breakdown | Implemented |
| 8 | 9.1 | Alert severity panel and notification within 3 seconds | Implemented |
| 8 | 9.2 | Rule form, validation, duration selector and deletion | Implemented |
| 8 | 9.3 | Severity/time/status filtering and separate acknowledged section | Implemented |
| 8 | 9.4 | Detection/confidence trends, 1h/6h/24h/7d, tooltips and per-device filtering | Implemented with browser-persisted history |
| 9 | 10.1 | Dashboard page assembly and telemetry initialization | Implemented |
| 9 | 10.2 | Devices page assembly | Implemented |
| 9 | 10.3 | Alerts page assembly | Implemented |
| 9 | 10.4 | History page assembly | Implemented |

## Optional tasks intentionally omitted

The original plan marks the property-based tests as optional (`*`). Those optional tasks are not added: 2.2, 2.5, 3.3, 4.2, 4.4, 5.2, 5.4 and 9.5.

## Integration and runtime caveats

- MQTT uses the secure HiveMQ browser endpoint `wss://broker.hivemq.com:8884/mqtt`, preserving the endpoint used in the user's working setup. The MQTT consumer keeps a harmless error listener on retired clients to absorb late errors during teardown and guards callbacks by client identity.
- The supplied 5B payload does not provide a stable `device_id`; the adapter therefore groups data by domain. Three domain-level devices are expected from the supplied mock scenarios, not a fixed sensor count.
- 5B currently omits GPS, actual FPS and source image/frame bytes. 5C labels domain locations as illustrative, latency-derived FPS as estimated, and bounding-box rendering as schematic until those upstream fields are supplied.
- Telemetry, alert rules and alert history persist in browser localStorage across reloads. This is single-browser persistence, capped at 10,000 telemetry messages/seven days and 2,000 alert records; it is not a centralized multi-user database.
- The separate WebSocket consumer is implemented, but no WebSocket endpoint was provided in the 5B handoff, so it remains unconfigured by default.

## Validation performed in this build environment

- TypeScript/TSX transpilation syntax check: 36 files, zero syntax diagnostics.
- Pure-module smoke checks passed for backoff cap, time-window aggregation/histogram, low-confidence alert evaluation, hotspot clustering and 5B payload normalization.
- MQTT lifecycle simulation passed for replacing a pending client, connecting/subscribing the active client, and absorbing a late teardown error.
- Full Next.js production build, ESLint and dependency-backed semantic TypeScript check were not run because `npm ci` could not complete: the package registry timed out and offline cache did not contain the locked Zustand package. Run those checks after installing dependencies in the user's environment.

## Update: non-5B changes completed

- WebSocket consumer, configuration and status UI removed. MQTT is the only telemetry path.
- Map: auto-fit runs once when devices first appear, then only on the "Fit devices" control, so zoom and pan are kept. Tiles are non-wrapping with bounds and minimum zoom, so the world does not repeat.
- Class-count alert rules added. Operator name is configurable in Settings and recorded on acknowledgment.
- Long-term history: rollups (1-minute for 6 hours, 15-minute up to 7 days) back the 1h/24h aggregates, device 24h stats and all history charts.
- Raw telemetry persistence reduced to the last 15 minutes, which keeps browser storage within quota.
- Lint: 0 problems. Tests: 65 passing across 8 files.
- Remaining items depend on Team 5B's payload and are listed in the 5B request.

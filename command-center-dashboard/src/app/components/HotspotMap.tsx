"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Circle as LeafletCircle,
  CircleMarker,
  MapContainer,
  Marker,
  Popup,
  TileLayer,
  Tooltip as LeafletTooltip,
  useMap,
} from "react-leaflet";
import { Flame, Map as MapIcon, MapPin, Maximize2, Sparkles, X } from "lucide-react";
import { useDashboardStore } from "@/lib/store/dashboardStore";
import { useDemoStore } from "@/lib/demo/demo-state-store";
import type { DeviceState, HotspotCluster } from "@/lib/types";
import { clusterDetections } from "@/lib/map/clustering";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

type MapMode = "street" | "intensity";

function formatTimestamp(timestamp: number): string {
  if (!Number.isFinite(timestamp)) return "Unavailable";
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "Unavailable";
  return date.toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function formatLocation(device: DeviceState): string {
  return `${device.location.lat.toFixed(5)}, ${device.location.lng.toFixed(5)}`;
}

function deviceStateClass(device: DeviceState, minFpsThreshold: number): string {
  if (device.status === "offline") return "cc-neutral";
  if (device.fps < minFpsThreshold) return "cc-warning";
  return "cc-positive";
}

function deviceStateLabel(device: DeviceState, minFpsThreshold: number): string {
  if (device.status === "offline") return "Offline · provisional";
  if (device.fps < minFpsThreshold) return "Reported online · low FPS";
  return "Online · latest report";
}

function createDeviceIcon(device: DeviceState, selected: boolean, minFpsThreshold: number): L.DivIcon {
  const markerState = device.status === "offline"
    ? "offline"
    : device.fps < minFpsThreshold
      ? "warning"
      : "online";
  const selectedClass = selected ? " cc-map-marker--selected" : "";
  return L.divIcon({
    className: "cc-map-marker-wrap",
    html: `<span class="cc-map-marker cc-map-marker--${markerState}${selectedClass}" aria-hidden="true"></span>`,
    iconSize: [29, 30],
    iconAnchor: [14, 29],
    tooltipAnchor: [0, -26],
  });
}

function DevicePreview({
  device,
  onMoreDetails,
  minFpsThreshold,
}: {
  device: DeviceState;
  onMoreDetails: (deviceId: string) => void;
  minFpsThreshold: number;
}) {
  return (
    <div className="min-w-48 space-y-2 p-3 text-xs text-foreground">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate font-semibold text-foreground">{device.deviceId}</p>
          <p className="mt-1 text-muted-foreground">Camera / sensor</p>
        </div>
        <span className={`shrink-0 text-[11px] font-medium ${deviceStateClass(device, minFpsThreshold)}`}>
          {device.status === "offline" ? "Offline" : device.fps < minFpsThreshold ? "Low FPS" : "Online"}
        </span>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 border-t border-border pt-2 text-[11px]">
        <dt className="text-muted-foreground">FPS</dt>
        <dd className="text-right font-medium tabular-nums text-foreground">{device.fps.toFixed(1)}</dd>
        <dt className="text-muted-foreground">Last seen</dt>
        <dd className="text-right tabular-nums text-foreground">{formatTimestamp(device.lastSeen)}</dd>
      </dl>
      <button
        type="button"
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          onMoreDetails(device.deviceId);
        }}
        className="inline-flex min-h-8 w-full items-center justify-center gap-1.5 rounded-md bg-primary px-2.5 text-xs font-medium text-primary-foreground hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        More details
      </button>
    </div>
  );
}

function DetailValue({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="min-w-0 border-b border-border py-3 last:border-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 break-words text-sm font-medium tabular-nums text-foreground">{value}</dd>
    </div>
  );
}

function DeviceDetailsDrawer({
  device,
  drawerRef,
  onClose,
  minFpsThreshold,
}: {
  device: DeviceState;
  drawerRef: React.RefObject<HTMLElement | null>;
  onClose: () => void;
  minFpsThreshold: number;
}) {
  const detections = device.detections ?? [];
  const lastSeenDate = Number.isFinite(device.lastSeen) ? new Date(device.lastSeen) : null;
  const lastSeenIso = lastSeenDate && !Number.isNaN(lastSeenDate.getTime())
    ? lastSeenDate.toISOString()
    : undefined;

  return (
    <aside
      ref={drawerRef}
      role="dialog"
      aria-label={`Details for device ${device.deviceId}`}
      className="cc-device-drawer flex max-h-dvh flex-col overflow-hidden border-border bg-card shadow-2xl"
    >
      <header className="flex items-start justify-between gap-4 border-b border-border px-5 py-4">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">Selected camera / sensor</p>
          <h3 className="mt-1 break-all text-lg font-semibold tracking-tight text-foreground">{device.deviceId}</h3>
        </div>
        <button
          type="button"
          data-close-details
          onClick={onClose}
          aria-label="Close device details"
          className="grid size-9 shrink-0 place-items-center rounded-md border border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        <div className="flex items-center justify-between gap-3 border-b border-border pb-3">
          <span className="text-xs text-muted-foreground">Latest reported state</span>
          <span className={`text-xs font-semibold ${deviceStateClass(device, minFpsThreshold)}`}>{deviceStateLabel(device, minFpsThreshold)}</span>
        </div>

        <section className="pt-4" aria-labelledby="device-location-heading">
          <h4 id="device-location-heading" className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            <MapPin className="size-3.5 text-primary" aria-hidden="true" /> Location
          </h4>
          <p className="mt-2 font-mono text-sm tabular-nums text-foreground">{formatLocation(device)}</p>
        </section>

        <section className="mt-5" aria-labelledby="device-health-heading">
          <h4 id="device-health-heading" className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Reported health</h4>
          <dl className="mt-1 grid grid-cols-2 gap-x-5">
            <DetailValue label="Frames per second" value={device.fps.toFixed(1)} />
            <DetailValue label="Latency" value={`${device.latencyMs} ms`} />
            <DetailValue label="Detections · latest report" value={device.detectionCount} />
            <DetailValue label="Average confidence" value={device.avgConfidence > 0 ? `${(device.avgConfidence * 100).toFixed(1)}%` : "Unavailable"} />
            <DetailValue
              label="Last seen"
              value={lastSeenIso ? formatTimestamp(device.lastSeen) : "Unavailable"}
            />
          </dl>
          {lastSeenIso && <time className="sr-only" dateTime={lastSeenIso}>{lastSeenIso}</time>}
        </section>

        <section className="mt-5" aria-labelledby="device-detections-heading">
          <div className="flex items-center justify-between gap-3">
            <h4 id="device-detections-heading" className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Latest detection details</h4>
            <span className="text-xs tabular-nums text-muted-foreground">{detections.length}</span>
          </div>
          {detections.length > 0 ? (
            <ul className="mt-2 divide-y divide-border border-y border-border">
              {detections.map((detection, index) => (
                <li key={`${detection.classLabel}-${index}`} className="py-3">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm font-medium text-foreground">{detection.classLabel}</span>
                    <span className="text-xs tabular-nums text-muted-foreground">{(detection.confidence * 100).toFixed(1)}% confidence</span>
                  </div>
                  <p className="mt-1 font-mono text-[11px] text-muted-foreground">
                    Box: x {detection.boundingBox.x}, y {detection.boundingBox.y}, w {detection.boundingBox.width}, h {detection.boundingBox.height}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 border-y border-border py-3 text-sm text-muted-foreground">No detection details in the latest report.</p>
          )}
        </section>
      </div>

      <footer className="border-t border-border px-5 py-3 text-[11px] leading-5 text-muted-foreground">
        Values reflect the latest available device report; offline state is provisional.
      </footer>
    </aside>
  );
}


/**
 * Fits the map to the reporting devices once, when they first appear, and
 * again only when the operator presses "Fit devices" (fitRequest changes).
 * It must NOT refit on every telemetry update: the device list changes on
 * each message, and refitting snapped the user's zoom and pan back instantly.
 */
function MapViewport({ devices, fitRequest }: { devices: DeviceState[]; fitRequest: number }) {
  const map = useMap();
  const hasFitted = useRef(false);
  const lastFitRequest = useRef(fitRequest);

  useEffect(() => {
    const explicitRequest = fitRequest !== lastFitRequest.current;
    lastFitRequest.current = fitRequest;
    if (devices.length === 0) return;
    if (hasFitted.current && !explicitRequest) return;

    hasFitted.current = true;
    if (devices.length === 1) {
      map.setView([devices[0].location.lat, devices[0].location.lng], Math.max(map.getZoom(), 12));
      return;
    }
    const bounds = L.latLngBounds(devices.map((device) => [device.location.lat, device.location.lng] as [number, number]));
    map.fitBounds(bounds, { padding: [36, 36], maxZoom: 13 });
  }, [devices, fitRequest, map]);
  return null;
}

// Stops the basemap repeating horizontally ("looping world") and keeps the
// view inside one world. Latitude is clamped to Web Mercator's valid range.
const WORLD_BOUNDS: [[number, number], [number, number]] = [[-85, -180], [85, 180]];
// Zoom-out cap. Below this level the basemap requests very many tiles, which
// triggers rate limits and tile errors, and the view is no longer useful.
const MIN_MAP_ZOOM = 4;
const MAX_MAP_ZOOM = 18;
// Tile failures are counted over a rolling window. A handful of failed
// requests (rate limits, network blips) must not disable the basemap.
const TILE_ERROR_WINDOW_MS = 30_000;
const TILE_ERROR_THRESHOLD = 20;
const OSM_TILES = "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";
const CARTO_TILES = "https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png";

export default function HotspotMap() {
  const isDemoActive = useDemoStore((state) => state.isDemoActive);
  const devices = useDashboardStore((state) => state.devices);
  const deviceList = useMemo(() => Object.values(devices || {}), [devices]);
  const minFpsThreshold = useDashboardStore((state) => state.minFpsThreshold);
  const [mode, setMode] = useState<MapMode>("street");
  const [selectedCluster, setSelectedCluster] = useState<HotspotCluster | null>(null);
  const [tileProvider, setTileProvider] = useState<"osm" | "carto" | "failed">("osm");
  const tileErrorTimes = useRef<number[]>([]);
  // Switch provider only after repeated errors. The tile layer itself is never
  // unmounted, so it recovers as soon as tiles load again.
  const handleTileError = useCallback(() => {
    const now = Date.now();
    const recent = tileErrorTimes.current.filter((time) => now - time < TILE_ERROR_WINDOW_MS);
    recent.push(now);
    tileErrorTimes.current = recent;
    if (recent.length < TILE_ERROR_THRESHOLD) return;
    tileErrorTimes.current = [];
    setTileProvider((current) => (current === "osm" ? "carto" : current === "carto" ? "failed" : current));
  }, []);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
  const [hoveredDeviceId, setHoveredDeviceId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [fitRequest, setFitRequest] = useState(0);
  const drawerRef = useRef<HTMLElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const locatedDevices = useMemo(
    () => deviceList.filter((device) => device?.location?.lat != null && device?.location?.lng != null),
    [deviceList],
  );
  const selectedDevice = deviceList.find((device) => device.deviceId === selectedDeviceId);
  const hotspotClusters = useMemo(() => clusterDetections(
    locatedDevices.flatMap((device) => device.detections.map((detection) => ({
      lat: device.location.lat, lng: device.location.lng, confidence: detection.confidence, deviceId: device.deviceId,
    }))), 2), [locatedDevices]);

  const intensityPoints = useMemo(() => {
    if (locatedDevices.length === 0) return [];

    const latitudes = locatedDevices.map((device) => device.location.lat);
    const longitudes = locatedDevices.map((device) => device.location.lng);
    const minLat = Math.min(...latitudes);
    const maxLat = Math.max(...latitudes);
    const minLng = Math.min(...longitudes);
    const maxLng = Math.max(...longitudes);
    const latSpan = maxLat - minLat;
    const lngSpan = maxLng - minLng;
    const maxDetections = Math.max(...locatedDevices.map((device) => device.detectionCount), 0);

    return locatedDevices.map((device) => ({
      device,
      x: lngSpan === 0 ? 50 : 8 + ((device.location.lng - minLng) / lngSpan) * 84,
      y: latSpan === 0 ? 50 : 92 - ((device.location.lat - minLat) / latSpan) * 84,
      intensity: maxDetections > 0 ? device.detectionCount / maxDetections : 0,
    }));
  }, [locatedDevices]);

  const openDetails = useCallback((deviceId: string) => {
    previousFocusRef.current = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    setSelectedDeviceId(deviceId);
    setDrawerOpen(true);
  }, []);

  const closeDetails = useCallback(() => {
    setDrawerOpen(false);
    setSelectedDeviceId(null);
  }, []);

  useEffect(() => {
    if (!drawerOpen) return;
    const panel = drawerRef.current;
    const closeButton = panel?.querySelector<HTMLButtonElement>("[data-close-details]");
    closeButton?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeDetails();
        return;
      }
      if (event.key !== "Tab" || !panel) return;
      const focusable = Array.from(panel.querySelectorAll<HTMLElement>(
        'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ));
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      previousFocusRef.current?.focus();
      previousFocusRef.current = null;
    };
  }, [drawerOpen, selectedDeviceId, closeDetails]);

  const defaultCenter: [number, number] = [18.5204, 73.8567];
  const locationEmptyMessage = deviceList.length === 0
    ? "Waiting for telemetry"
    : "Location unavailable for reported devices";

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 rounded-md border border-border bg-muted p-1" role="group" aria-label="Map display mode">
          <button
            type="button"
            onClick={() => setMode("street")}
            aria-pressed={mode === "street"}
            className={`inline-flex min-h-9 items-center gap-2 rounded px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${mode === "street" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
          >
            <MapIcon className="size-4" aria-hidden="true" /> Street
          </button>
          <button
            type="button"
            onClick={() => setMode("intensity")}
            aria-pressed={mode === "intensity"}
            className={`inline-flex min-h-9 items-center gap-2 rounded px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${mode === "intensity" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
          >
            <Flame className="size-4" aria-hidden="true" /> Intensity
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {mode === "street" && (
            <button
              type="button"
              onClick={() => setFitRequest((value) => value + 1)}
              className="inline-flex min-h-9 items-center gap-2 rounded-md border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Maximize2 className="size-3.5" aria-hidden="true" /> Fit devices
            </button>
          )}
          {isDemoActive && (
            <span className="inline-flex items-center gap-1 rounded border border-primary/30 bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary">
              <Sparkles className="size-3" aria-hidden="true" />
              Simulated Pune fleet
            </span>
          )}
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span>{hotspotClusters.length} hotspot cluster{hotspotClusters.length === 1 ? "" : "s"}</span>
            <span aria-hidden="true">·</span>
            <span>{mode === "street"
              ? isDemoActive
                ? "Simulated Pune GPS coordinates · smooth bounded drift"
                : "Illustrative domain locations · 5B payload currently contains no GPS coordinates"
              : isDemoActive
                ? "Simulated intensity follows dynamic generated detections"
                : "Relative intensity by device · locations are illustrative until GPS is supplied"}</span>
          </div>
        </div>
      </div>

      <div className="relative z-0 isolate h-[500px] min-w-0 w-full overflow-hidden rounded-lg border border-border bg-background">
        {mode === "street" ? (
          <>
            <MapContainer
              center={defaultCenter}
              zoom={12}
              minZoom={MIN_MAP_ZOOM}
              maxZoom={MAX_MAP_ZOOM}
              scrollWheelZoom
              worldCopyJump={false}
              maxBounds={WORLD_BOUNDS}
              maxBoundsViscosity={1}
              style={{ height: "100%", width: "100%" }}
            >
              <MapViewport devices={locatedDevices} fitRequest={fitRequest} />
              <TileLayer
                key={tileProvider}
                noWrap
                url={tileProvider === "osm" ? OSM_TILES : CARTO_TILES}
                subdomains={tileProvider === "osm" ? "abc" : "abcd"}
                attribution={tileProvider === "osm" ? "&copy; OpenStreetMap contributors" : "&copy; OpenStreetMap &copy; CARTO"}
                eventHandlers={{ tileerror: handleTileError }}
              />
              {hotspotClusters.map((cluster, index) => (
                <CircleMarker
                  key={`hotspot-${index}-${cluster.centroid.lat}-${cluster.centroid.lng}`}
                  center={[cluster.centroid.lat, cluster.centroid.lng]}
                  radius={Math.min(28, 9 + Math.sqrt(cluster.detectionCount) * 5)}
                  pathOptions={{ color: "#f59e0b", weight: 2, fillColor: "#f59e0b", fillOpacity: 0.28 + Math.min(0.45, cluster.detectionCount * 0.05) }}
                  eventHandlers={{ click: () => setSelectedCluster(cluster) }}
                >
                  <Popup>
                    <div className="min-w-52 space-y-2 text-xs">
                      <p className="font-semibold">Geographic hotspot</p>
                      <p>{cluster.detectionCount} detection{cluster.detectionCount === 1 ? "" : "s"}</p>
                      <div><p className="font-medium">Top confidence scores</p><p>{cluster.topConfidences.map((value) => `${(value * 100).toFixed(1)}%`).join(" · ") || "No scores"}</p></div>
                      <div><p className="font-medium">Contributing devices</p><p className="break-all">{cluster.deviceIds.join(", ")}</p></div>
                      <p className="text-amber-700">{locatedDevices.some((device) => device.locationSource === "illustrative") ? "Some locations are illustrative, not GPS-reported." : "Based on reported coordinates."}</p>
                    </div>
                  </Popup>
                </CircleMarker>
              ))}
              {locatedDevices.map((device) => {
                const selected = device.deviceId === selectedDeviceId;
                const circleColor = device.detectionCount >= 2 ? "var(--cc-critical)" : "var(--cc-positive)";
                return (
                  <Fragment key={device.deviceId}>
                    <LeafletCircle
                      center={[device.location.lat, device.location.lng]}
                      radius={200}
                      pathOptions={{ fillOpacity: 0.2, weight: 1.5, fillColor: circleColor, color: circleColor }}
                    />
                    <Marker
                    position={[device.location.lat, device.location.lng]}
                    icon={createDeviceIcon(device, selected, minFpsThreshold)}
                    keyboard
                    title={`${device.deviceId}, camera or sensor at ${formatLocation(device)}`}
                    alt={`${device.deviceId}, camera or sensor at ${formatLocation(device)}`}
                    eventHandlers={{ click: () => setSelectedDeviceId(device.deviceId) }}
                  >
                    <LeafletTooltip direction="top" interactive className="cc-map-tooltip">
                      <DevicePreview device={device} onMoreDetails={openDetails} minFpsThreshold={minFpsThreshold} />
                    </LeafletTooltip>
                    <Popup>
                      <DevicePreview device={device} onMoreDetails={openDetails} minFpsThreshold={minFpsThreshold} />
                    </Popup>
                    </Marker>
                  </Fragment>
                );
              })}
            </MapContainer>
            {tileProvider === "failed" && <div className="absolute left-3 top-3 z-[500] rounded-lg border border-amber-500/40 bg-card/95 px-3 py-2 text-xs text-foreground shadow">Map tiles unavailable. Device and hotspot overlays remain available; check your connection.</div>}
            {locatedDevices.length === 0 && (
              <div className="pointer-events-none absolute inset-0 z-[400] grid place-items-center">
                <span className="rounded-md border border-border bg-card px-3 py-2 text-sm text-muted-foreground shadow-lg" role="status">
                  {locationEmptyMessage}
                </span>
              </div>
            )}
          </>
        ) : (
          <div className="cc-intensity-map relative h-full w-full overflow-hidden" role="group" aria-label="Telemetry intensity view of device locations">
            {intensityPoints.length > 0 ? (
              <>
                {intensityPoints.map(({ device, x, y, intensity }) => {
                  const isSelected = device.deviceId === selectedDeviceId;
                  const isHovered = device.deviceId === hoveredDeviceId;
                  const tooltipHorizontal = x < 24 ? "left-0" : x > 76 ? "right-0" : "left-1/2 -translate-x-1/2";
                  const tooltipVertical = y < 32 ? "top-full mt-2" : "bottom-full mb-2";
                  const heatStrength = Math.round(12 + intensity * 30);
                  const heatFade = Math.round(8 + intensity * 20);
                  return (
                    <div
                      key={device.deviceId}
                      className="absolute z-10"
                      style={{ left: `${x}%`, top: `${y}%`, transform: "translate(-50%, -50%)" }}
                      onMouseEnter={() => setHoveredDeviceId(device.deviceId)}
                      onMouseLeave={() => setHoveredDeviceId(null)}
                      onFocusCapture={() => setHoveredDeviceId(device.deviceId)}
                      onBlurCapture={(event) => {
                        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setHoveredDeviceId(null);
                      }}
                    >
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute left-1/2 top-1/2 block rounded-full"
                        style={{
                          width: `${72 + intensity * 132}px`,
                          height: `${72 + intensity * 132}px`,
                          transform: "translate(-50%, -50%)",
                          background: `radial-gradient(circle, color-mix(in oklch, var(--cc-warning) ${heatStrength}%, transparent) 0%, color-mix(in oklch, var(--cc-critical) ${heatFade}%, transparent) 42%, transparent 74%)`,
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedDeviceId(device.deviceId);
                          setHoveredDeviceId(device.deviceId);
                        }}
                        aria-label={`Show summary for ${device.deviceId}, camera or sensor at ${formatLocation(device)}`}
                        aria-expanded={isHovered}
                        className={`relative z-10 grid size-8 place-items-center rounded-full border-2 bg-primary text-[10px] font-semibold text-primary-foreground shadow-md transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background ${isSelected ? "outline outline-2 outline-primary outline-offset-2" : "border-card"}`}
                      >
                        <MapPin className="size-4" aria-hidden="true" />
                      </button>
                      {isHovered && (
                        <div
                          role="group"
                          aria-label={`Preview for ${device.deviceId}`}
                          className={`absolute ${tooltipHorizontal} ${tooltipVertical} z-30 w-56 rounded-lg border border-border bg-card text-foreground shadow-xl`}
                        >
                          <DevicePreview device={device} onMoreDetails={openDetails} minFpsThreshold={minFpsThreshold} />
                        </div>
                      )}
                    </div>
                  );
                })}
                <div className="absolute bottom-3 left-3 flex items-center gap-2 rounded-md border border-border bg-card/95 px-3 py-2 text-[11px] text-muted-foreground shadow-sm">
                  <span>Lower intensity</span>
                  <span className="h-2 w-16 rounded-full" style={{ background: "linear-gradient(90deg, var(--cc-positive), var(--cc-warning), var(--cc-critical))" }} aria-hidden="true" />
                  <span>Higher</span>
                </div>
              </>
            ) : (
              <div className="grid h-full place-items-center px-4 text-center text-sm text-muted-foreground" role="status">
                {locationEmptyMessage}
              </div>
            )}
          </div>
        )}

        {drawerOpen && selectedDevice && (
          <>
            <button
              type="button"
              aria-label="Close device details"
              onClick={closeDetails}
              className="absolute inset-0 z-[690] bg-black/25"
            />
            <DeviceDetailsDrawer device={selectedDevice} drawerRef={drawerRef} onClose={closeDetails} minFpsThreshold={minFpsThreshold} />
          </>
        )}
      </div>
      {hotspotClusters.length > 0 && (
        <div className="rounded-lg border border-border bg-card p-3">
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm font-semibold text-foreground">Hotspot clusters</p>
            <span className="text-xs text-muted-foreground">{hotspotClusters.length} cluster{hotspotClusters.length === 1 ? "" : "s"} · 2 km grouping radius</span>
          </div>
          <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {hotspotClusters.map((cluster, index) => (
              <button key={`cluster-summary-${index}`} type="button" onClick={() => setSelectedCluster(cluster)} className={`rounded-md border p-3 text-left transition-colors ${selectedCluster === cluster ? "border-primary bg-primary/5" : "border-border hover:bg-muted"}`}>
                <span className="block text-xs font-semibold text-foreground">Hotspot {index + 1} · {cluster.detectionCount} detections</span>
                <span className="mt-1 block text-[11px] text-muted-foreground">{cluster.deviceIds.length} contributing device{cluster.deviceIds.length === 1 ? "" : "s"}</span>
                <span className="mt-1 block text-[11px] text-muted-foreground">Top confidence: {cluster.topConfidences[0] == null ? "—" : `${(cluster.topConfidences[0] * 100).toFixed(1)}%`}</span>
              </button>
            ))}
          </div>
          {selectedCluster && <div className="mt-3 rounded-md bg-muted p-3 text-xs"><p className="font-semibold text-foreground">Selected hotspot details</p><p className="mt-1 text-muted-foreground">{selectedCluster.detectionCount} detections · centroid {selectedCluster.centroid.lat.toFixed(5)}, {selectedCluster.centroid.lng.toFixed(5)}</p><p className="mt-1 text-muted-foreground">Top confidences: {selectedCluster.topConfidences.map((value) => `${(value * 100).toFixed(1)}%`).join(", ") || "—"}</p><p className="mt-1 break-all text-muted-foreground">Devices: {selectedCluster.deviceIds.join(", ")}</p></div>}
        </div>
      )}
    </div>
  );
}

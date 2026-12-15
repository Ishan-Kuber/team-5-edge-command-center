import type { Detection, TelemetryMessage } from "@/lib/types";

type Json = Record<string, unknown>;
const DOMAIN_LOCATIONS: Record<string, { lat: number; lng: number }> = {
  agriculture: { lat: 18.5204, lng: 73.8567 },
  ships: { lat: 18.9489, lng: 72.95 },
  space_electronics: { lat: 12.9716, lng: 77.5946 },
};
const FALLBACK_LOCATION = { lat: 18.5204, lng: 73.8567 };
const isRecord = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const asArray = (v: unknown): unknown[] => Array.isArray(v) ? v : [];
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const round4 = (v: number) => Math.round(v * 10000) / 10000;
function toMilliseconds(value: unknown): number {
  if (isNum(value)) return value < 1e12 ? Math.round(value * 1000) : value;
  if (typeof value === "string") { const parsed = Date.parse(value); if (!Number.isNaN(parsed)) return parsed; }
  return Date.now();
}
function isNativeMessage(data: unknown): data is TelemetryMessage {
  return isRecord(data) && typeof data.deviceId === "string" && isNum(data.timestamp) &&
    isRecord(data.location) && Array.isArray(data.detections) && isRecord(data.metrics);
}
export function adaptEdgePayload(data: unknown): TelemetryMessage | null {
  if (!isRecord(data) || !Array.isArray(data.bounding_boxes)) return null;
  const boxes = asArray(data.bounding_boxes), labels = asArray(data.class_labels);
  const confidences = asArray(data.confidence_scores), globalIds = asArray(data.global_class_ids);
  const pseudoFlags = asArray(data.pseudo_box_flags);
  const domain = typeof data.domain === "string" && data.domain ? data.domain : "unknown";
  const deviceId = typeof data.device_id === "string" && data.device_id ? data.device_id : `edge-${domain}`;
  const detections: Detection[] = [];
  const count = Math.min(boxes.length, labels.length, confidences.length);
  for (let i = 0; i < count; i++) {
    const box = boxes[i], label = labels[i], confidence = confidences[i];
    if (!Array.isArray(box) || box.length < 4 || !box.slice(0, 4).every(isNum) || typeof label !== "string" || !isNum(confidence)) continue;
    const [x1, y1, x2, y2] = box as number[];
    const globalId = globalIds[i];
    detections.push({ classLabel: label, confidence: clamp01(confidence),
      boundingBox: { x: x1, y: y1, width: round4(Math.max(0, x2 - x1)), height: round4(Math.max(0, y2 - y1)) },
      globalClassId: isNum(globalId) ? globalId : undefined, pseudoBox: pseudoFlags[i] === true });
  }
  const latencyMs = isNum(data.latency_ms) ? data.latency_ms : isNum(data.inference_latency_ms) ? data.inference_latency_ms : 0;
  const payloadLocation = isRecord(data.location) ? data.location : null;
  const hasReportedLocation = !!payloadLocation && isNum(payloadLocation.lat) && isNum(payloadLocation.lng);
  const location = hasReportedLocation ? { lat: payloadLocation!.lat as number, lng: payloadLocation!.lng as number } : (DOMAIN_LOCATIONS[domain] ?? FALLBACK_LOCATION);
  const reportedFps = isNum(data.fps) ? data.fps : isNum(data.frames_per_second) ? data.frames_per_second : null;
  const thumbRaw = data.frame_thumbnail_jpeg_b64;
  const frameThumbnailJpegB64 = typeof thumbRaw === "string" && thumbRaw.length <= 40_000 && /^[A-Za-z0-9+/=]+$/.test(thumbRaw)
    ? thumbRaw : undefined;
  return {
    deviceId, timestamp: toMilliseconds(data.timestamp), location, detections,
    metrics: { fps: reportedFps ?? (latencyMs > 0 ? Math.round((1000 / latencyMs) * 10) / 10 : 0), latencyMs, status: "online" },
    domain, frameId: typeof data.frame_id === "string" ? data.frame_id : undefined,
    modelName: typeof data.model_name === "string" ? data.model_name : undefined,
    locationSource: hasReportedLocation ? "reported" : "illustrative",
    fpsSource: reportedFps === null ? "estimated_from_latency" : "reported",
    frameThumbnailJpegB64,
  };
}
export function normalizeTelemetry(data: unknown): TelemetryMessage | null {
  if (isNativeMessage(data)) return data;
  return adaptEdgePayload(data);
}

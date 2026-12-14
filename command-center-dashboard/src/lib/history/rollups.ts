import type { TelemetryMessage } from "@/lib/types";

/**
 * Compact long-term history (Requirement 7: 1h, 6h, 24h and 7d views).
 *
 * Raw telemetry is kept only for minutes (it is capped and persisted in
 * small amounts). Rollups keep per-device totals instead:
 *   - 1-minute buckets for the most recent FINE_RETENTION_MS
 *   - 15-minute buckets for older data, up to ROLLUP_RETENTION_MS
 * Browser storage limits (about 5 MB) bound the size of this store.
 */
export const FINE_SPAN_MS = 60_000;
export const COARSE_SPAN_MS = 15 * 60_000;
export const FINE_RETENTION_MS = 6 * 60 * 60_000;
export const ROLLUP_RETENTION_MS = 7 * 24 * 60 * 60_000;
export const CONFIDENCE_BUCKETS = 10;
const MAINTENANCE_INTERVAL_MS = 60_000;

export interface Rollup {
  /** Bucket start in ms, aligned to `span`. */
  start: number;
  span: number;
  deviceId: string;
  messages: number;
  detections: number;
  confidenceSum: number;
  histogram: number[];
  classCounts: Record<string, number>;
}

export interface RollupTotals {
  messages: number;
  detections: number;
  confidenceSum: number;
  histogram: number[];
  classCounts: Record<string, number>;
}

export interface TrendPoint {
  timestamp: number;
  detections: number;
  avgConfidence: number | null;
  messages: number;
}

const emptyHistogram = (): number[] => new Array(CONFIDENCE_BUCKETS).fill(0);

function bucketIndex(confidence: number): number {
  const clamped = Math.max(0, Math.min(1, confidence));
  return Math.min(Math.floor(clamped * CONFIDENCE_BUCKETS), CONFIDENCE_BUCKETS - 1);
}

function keyOf(start: number, span: number, deviceId: string): string {
  return `${span}|${start}|${deviceId}`;
}

function mergeInto(target: Rollup, source: Rollup): void {
  target.messages += source.messages;
  target.detections += source.detections;
  target.confidenceSum += source.confidenceSum;
  for (let i = 0; i < CONFIDENCE_BUCKETS; i++) target.histogram[i] += source.histogram[i] ?? 0;
  for (const [label, count] of Object.entries(source.classCounts)) {
    target.classCounts[label] = (target.classCounts[label] ?? 0) + count;
  }
}

function cloneRollup(rollup: Rollup): Rollup {
  return { ...rollup, histogram: [...rollup.histogram], classCounts: { ...rollup.classCounts } };
}

export class RollupStore {
  private entries = new Map<string, Rollup>();
  private revision = 0;
  private lastMaintenanceAt = 0;

  /** Increments on every change so React views can re-query. */
  get version(): number {
    return this.revision;
  }

  get size(): number {
    return this.entries.size;
  }

  record(message: TelemetryMessage): void {
    const start = Math.floor(message.timestamp / FINE_SPAN_MS) * FINE_SPAN_MS;
    const delta: Rollup = {
      start,
      span: FINE_SPAN_MS,
      deviceId: message.deviceId,
      messages: 1,
      detections: message.detections.length,
      confidenceSum: 0,
      histogram: emptyHistogram(),
      classCounts: {},
    };
    for (const detection of message.detections) {
      delta.confidenceSum += detection.confidence;
      delta.histogram[bucketIndex(detection.confidence)] += 1;
      delta.classCounts[detection.classLabel] = (delta.classCounts[detection.classLabel] ?? 0) + 1;
    }
    this.add(delta);
    this.revision++;
  }

  private add(delta: Rollup): void {
    const key = keyOf(delta.start, delta.span, delta.deviceId);
    const existing = this.entries.get(key);
    if (existing) mergeInto(existing, delta);
    else this.entries.set(key, cloneRollup(delta));
  }

  /** Coarsens old fine buckets and drops anything past retention. Cheap to call often; runs at most once a minute. */
  maintain(now: number): void {
    if (now - this.lastMaintenanceAt < MAINTENANCE_INTERVAL_MS) return;
    this.lastMaintenanceAt = now;

    const fineCutoff = now - FINE_RETENTION_MS;
    const retentionCutoff = now - ROLLUP_RETENTION_MS;
    let changed = false;

    for (const [key, rollup] of Array.from(this.entries)) {
      if (rollup.start + rollup.span < retentionCutoff) {
        this.entries.delete(key);
        changed = true;
        continue;
      }
      if (rollup.span === FINE_SPAN_MS && rollup.start < fineCutoff) {
        this.entries.delete(key);
        const coarseStart = Math.floor(rollup.start / COARSE_SPAN_MS) * COARSE_SPAN_MS;
        this.add({ ...rollup, start: coarseStart, span: COARSE_SPAN_MS });
        changed = true;
      }
    }
    if (changed) this.revision++;
  }

  /** Totals for buckets overlapping [from, to]. Bucket-aligned: edges can include up to one span of extra data. */
  totals(from: number, to: number, deviceId: string | null = null): RollupTotals {
    const result: RollupTotals = { messages: 0, detections: 0, confidenceSum: 0, histogram: emptyHistogram(), classCounts: {} };
    for (const rollup of this.entries.values()) {
      if (deviceId && rollup.deviceId !== deviceId) continue;
      if (rollup.start + rollup.span <= from || rollup.start > to) continue;
      mergeInto(result as unknown as Rollup, rollup as unknown as Rollup);
    }
    return result;
  }

  /** Bucketed trend for history charts. */
  trend(now: number, rangeMs: number, buckets: number, deviceId: string | null = null): TrendPoint[] {
    const from = now - rangeMs;
    const bucketMs = rangeMs / buckets;
    const points = Array.from({ length: buckets }, (_, i) => ({
      timestamp: from + (i + 0.5) * bucketMs,
      detections: 0,
      confidenceSum: 0,
      messages: 0,
    }));
    for (const rollup of this.entries.values()) {
      if (deviceId && rollup.deviceId !== deviceId) continue;
      if (rollup.start + rollup.span <= from || rollup.start > now) continue;
      const index = Math.min(buckets - 1, Math.max(0, Math.floor((rollup.start - from) / bucketMs)));
      points[index].detections += rollup.detections;
      points[index].confidenceSum += rollup.confidenceSum;
      points[index].messages += rollup.messages;
    }
    return points.map((point) => ({
      timestamp: point.timestamp,
      detections: point.detections,
      messages: point.messages,
      avgConfidence: point.detections > 0 ? point.confidenceSum / point.detections : null,
    }));
  }

  toArray(): Rollup[] {
    return Array.from(this.entries.values(), cloneRollup);
  }

  static fromArray(items: unknown, now: number): RollupStore {
    const store = new RollupStore();
    if (!Array.isArray(items)) return store;
    for (const item of items as Rollup[]) {
      if (!item || typeof item.start !== "number" || typeof item.span !== "number" || typeof item.deviceId !== "string") continue;
      if (item.start + item.span < now - ROLLUP_RETENTION_MS) continue;
      store.add({
        ...item,
        histogram: Array.isArray(item.histogram) ? item.histogram.slice(0, CONFIDENCE_BUCKETS) : emptyHistogram(),
        classCounts: item.classCounts ?? {},
      });
    }
    store.revision = 1;
    return store;
  }
}

/** Rebuilds rollups from raw messages (used when restoring a version-1 save). */
export function rollupsFromMessages(messages: TelemetryMessage[]): RollupStore {
  const store = new RollupStore();
  for (const message of messages) store.record(message);
  return store;
}

import type { Alert, AlertRule } from "@/lib/types";

/** Metrics the engine needs from a time-window aggregation (see aggregation/time-window.ts). */
export interface RuleMetrics {
  detectionCount: number;
  detectionRate: number;
  avgConfidence: number;
  confidenceMin?: number;
  classCounts?: Record<string, number>;
}

export const DEFAULT_DEDUPE_WINDOW_MS = 60_000;

/**
 * Requirement 5 / Property 10: an alert is generated iff the metric value
 * satisfies `value <operator> threshold`, and the rule is not silenced.
 */
export function evaluateRule(
  rule: AlertRule,
  metrics: RuleMetrics,
  currentTime: number = Date.now(),
): Alert | null {
  if (isRuleSilenced(rule, currentTime)) return null;

  // With no detections there is no confidence to judge, so don't alert on it.
  if (rule.metricType === "confidence" && metrics.detectionCount === 0) return null;

  const metricValue = getMetricValue(rule, metrics);
  if (!compareThreshold(metricValue, rule.operator, rule.threshold)) return null;

  // Property 11: every generated alert carries the required fields.
  return {
    id: generateId(),
    ruleId: rule.id,
    ruleName: rule.name,
    deviceId: rule.deviceId,
    timestamp: currentTime,
    severity: rule.severity,
    metricValue,
    acknowledged: false,
    acknowledgedAt: null,
    acknowledgedBy: null,
  };
}

export function evaluateAllRules(
  rules: AlertRule[],
  metrics: RuleMetrics,
  currentTime: number = Date.now(),
): Alert[] {
  const alerts: Alert[] = [];
  for (const rule of rules) {
    const alert = evaluateRule(rule, metrics, currentTime);
    if (alert) alerts.push(alert);
  }
  return alerts;
}

function getMetricValue(rule: AlertRule, metrics: RuleMetrics): number {
  switch (rule.metricType) {
    case "detection_count":
      return metrics.detectionCount;
    case "detection_rate":
      return metrics.detectionRate;
    case "confidence":
      // Fire when any detection in the window falls below the minimum,
      // not only when the average does.
      return metrics.confidenceMin ?? metrics.avgConfidence;
    case "class_count":
      // Counts one class (e.g. dead_crop) in the window across all devices.
      return rule.classLabel ? metrics.classCounts?.[rule.classLabel] ?? 0 : 0;
    default:
      return 0;
  }
}

export function compareThreshold(
  value: number,
  operator: AlertRule["operator"],
  threshold: number,
): boolean {
  switch (operator) {
    case "gt":
      return value > threshold;
    case "lt":
      return value < threshold;
    case "gte":
      return value >= threshold;
    case "lte":
      return value <= threshold;
    default:
      return false;
  }
}

export function isRuleSilenced(rule: AlertRule, currentTime: number = Date.now()): boolean {
  return rule.silencedUntil !== null && currentTime < rule.silencedUntil;
}

let idCounter = 0;
function generateId(): string {
  idCounter = (idCounter + 1) % Number.MAX_SAFE_INTEGER;
  return `alert-${Date.now()}-${idCounter}-${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Drops repeat alerts for the same rule and device that fall within
 * `dedupeWindowMs` of the last alert kept for that pair. Input order is kept.
 */
export function deduplicateAlerts(
  alerts: Alert[],
  dedupeWindowMs: number = DEFAULT_DEDUPE_WINDOW_MS,
): Alert[] {
  const lastKept = new Map<string, number>();
  const result: Alert[] = [];
  for (const alert of alerts) {
    const key = `${alert.ruleId}::${alert.deviceId ?? ""}`;
    const previous = lastKept.get(key);
    if (previous !== undefined && Math.abs(alert.timestamp - previous) < dedupeWindowMs) {
      continue;
    }
    lastKept.set(key, alert.timestamp);
    result.push(alert);
  }
  return result;
}

import type { Alert, AlertRule } from "@/lib/types";

export const MIN_SILENCE_MS = 15 * 60 * 1000;
export const MAX_SILENCE_MS = 24 * 60 * 60 * 1000;
export const DEFAULT_ALERT_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

export interface AlertFilter {
  severities?: Alert["severity"][];
  acknowledged?: boolean;
  timeRange?: { start: number; end: number };
  ruleIds?: string[];
}

export function acknowledgeAlert(
  alert: Alert,
  userId: string,
  timestamp: number = Date.now(),
): Alert {
  return { ...alert, acknowledged: true, acknowledgedAt: timestamp, acknowledgedBy: userId };
}

/** Requirement 8.3: silence duration is clamped to 15 minutes to 24 hours. */
export function silenceRule(
  rule: AlertRule,
  durationMs: number,
  currentTime: number = Date.now(),
): AlertRule {
  const validDuration = Math.max(MIN_SILENCE_MS, Math.min(durationMs, MAX_SILENCE_MS));
  return { ...rule, silencedUntil: currentTime + validDuration };
}

export function unsilenceRule(rule: AlertRule): AlertRule {
  return { ...rule, silencedUntil: null };
}

export function filterAlerts(alerts: Alert[], filter: AlertFilter): Alert[] {
  return alerts.filter((alert) => {
    if (filter.severities && !filter.severities.includes(alert.severity)) return false;
    if (filter.acknowledged !== undefined && alert.acknowledged !== filter.acknowledged) return false;
    if (filter.timeRange) {
      if (alert.timestamp < filter.timeRange.start || alert.timestamp > filter.timeRange.end) return false;
    }
    if (filter.ruleIds && !filter.ruleIds.includes(alert.ruleId)) return false;
    return true;
  });
}

export function countUnacknowledgedAlerts(alerts: Alert[]): number {
  return alerts.filter((a) => !a.acknowledged).length;
}

export function countAlertsBySeverity(alerts: Alert[]): Record<Alert["severity"], number> {
  return {
    critical: alerts.filter((a) => a.severity === "critical").length,
    warning: alerts.filter((a) => a.severity === "warning").length,
    informational: alerts.filter((a) => a.severity === "informational").length,
  };
}

export function partitionAlerts(alerts: Alert[]): { unacknowledged: Alert[]; acknowledged: Alert[] } {
  return {
    unacknowledged: alerts.filter((a) => !a.acknowledged),
    acknowledged: alerts.filter((a) => a.acknowledged),
  };
}

export function sortAlertsByTimestamp(alerts: Alert[], newestFirst: boolean = true): Alert[] {
  return [...alerts].sort((a, b) => (newestFirst ? b.timestamp - a.timestamp : a.timestamp - b.timestamp));
}

export function getLatestAlertPerRule(alerts: Alert[]): Alert[] {
  const latest = new Map<string, Alert>();
  for (const alert of alerts) {
    const current = latest.get(alert.ruleId);
    if (!current || alert.timestamp > current.timestamp) latest.set(alert.ruleId, alert);
  }
  return Array.from(latest.values());
}

export function trimAlertHistory(
  alerts: Alert[],
  maxAge: number = DEFAULT_ALERT_RETENTION_MS,
  currentTime: number = Date.now(),
): Alert[] {
  const cutoff = currentTime - maxAge;
  return alerts.filter((a) => a.timestamp > cutoff);
}

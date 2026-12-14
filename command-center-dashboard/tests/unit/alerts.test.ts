import { describe, expect, it } from "vitest";
import { compareThreshold, deduplicateAlerts, evaluateRule } from "@/lib/alerts/engine";
import {
  acknowledgeAlert,
  countAlertsBySeverity,
  filterAlerts,
  getLatestAlertPerRule,
  silenceRule,
  trimAlertHistory,
} from "@/lib/alerts/management";
import type { Alert, AlertRule } from "@/lib/types";

const baseRule: AlertRule = {
  id: "r1",
  name: "Many dead crops",
  metricType: "detection_count",
  operator: "gt",
  threshold: 5,
  timeWindowMs: 60_000,
  severity: "critical",
  silencedUntil: null,
};
const metrics = { detectionCount: 6, detectionRate: 0.1, avgConfidence: 0.8, confidenceMin: 0.4 };
const NOW = 2_000_000;

describe("compareThreshold", () => {
  // Property 10: alert iff V <op> T.
  it.each([
    ["gt", 6, 5, true],
    ["gt", 5, 5, false],
    ["gte", 5, 5, true],
    ["lt", 4, 5, true],
    ["lt", 5, 5, false],
    ["lte", 5, 5, true],
  ] as const)("%s(%d, %d) -> %s", (op, value, threshold, expected) => {
    expect(compareThreshold(value, op, threshold)).toBe(expected);
  });
});

describe("evaluateRule", () => {
  // Property 11: generated alerts carry all required fields.
  it("produces an alert with required fields when breached", () => {
    const alert = evaluateRule(baseRule, metrics, NOW);
    expect(alert).not.toBeNull();
    expect(alert).toMatchObject({
      ruleId: "r1",
      ruleName: "Many dead crops",
      severity: "critical",
      metricValue: 6,
      timestamp: NOW,
      acknowledged: false,
      acknowledgedAt: null,
      acknowledgedBy: null,
    });
    expect(alert!.id).toEqual(expect.any(String));
  });

  it("returns null when not breached", () => {
    expect(evaluateRule(baseRule, { ...metrics, detectionCount: 5 }, NOW)).toBeNull();
  });

  it("returns null while silenced and resumes after the silence expires", () => {
    const silenced = { ...baseRule, silencedUntil: NOW + 60_000 };
    expect(evaluateRule(silenced, metrics, NOW)).toBeNull();
    expect(evaluateRule(silenced, metrics, NOW + 60_000)).not.toBeNull();
  });

  it("fires a low-confidence rule on the minimum, not the average", () => {
    const lowConf: AlertRule = { ...baseRule, metricType: "confidence", operator: "lt", threshold: 0.5 };
    const alert = evaluateRule(lowConf, metrics, NOW);
    expect(alert?.metricValue).toBeCloseTo(0.4);
  });

  it("never fires a confidence rule when the window has no detections", () => {
    const lowConf: AlertRule = { ...baseRule, metricType: "confidence", operator: "lt", threshold: 0.5 };
    expect(evaluateRule(lowConf, { ...metrics, detectionCount: 0, confidenceMin: 0 }, NOW)).toBeNull();
  });

  it("carries the device id for per-device rules", () => {
    expect(evaluateRule({ ...baseRule, deviceId: "edge-ships-01" }, metrics, NOW)?.deviceId).toBe("edge-ships-01");
  });
});

describe("deduplicateAlerts", () => {
  const make = (timestamp: number, deviceId?: string): Alert => ({
    id: `a-${timestamp}`,
    ruleId: "r1",
    ruleName: "x",
    deviceId,
    timestamp,
    severity: "warning",
    metricValue: 1,
    acknowledged: false,
    acknowledgedAt: null,
    acknowledgedBy: null,
  });

  it("drops repeats within the window for the same rule and device", () => {
    const kept = deduplicateAlerts([make(0), make(30_000), make(70_000)], 60_000);
    expect(kept.map((a) => a.timestamp)).toEqual([0, 70_000]);
  });

  it("keeps alerts for different devices within the same window", () => {
    const kept = deduplicateAlerts([make(0, "a"), make(1_000, "b")], 60_000);
    expect(kept).toHaveLength(2);
  });
});

describe("alert management", () => {
  it("acknowledge records timestamp and user", () => {
    const alert = evaluateRule(baseRule, metrics, NOW)!;
    const acked = acknowledgeAlert(alert, "operator-7", NOW + 5);
    expect(acked).toMatchObject({ acknowledged: true, acknowledgedAt: NOW + 5, acknowledgedBy: "operator-7" });
  });

  // Requirement 8.3: silence duration is between 15 minutes and 24 hours.
  it("clamps silence duration to 15 minutes .. 24 hours", () => {
    const min = 15 * 60 * 1000;
    const max = 24 * 60 * 60 * 1000;
    expect(silenceRule(baseRule, 1_000, NOW).silencedUntil).toBe(NOW + min);
    expect(silenceRule(baseRule, 999 * max, NOW).silencedUntil).toBe(NOW + max);
    expect(silenceRule(baseRule, 2 * min, NOW).silencedUntil).toBe(NOW + 2 * min);
  });

  // Property 18: filters combine with AND.
  it("filters by severity, acknowledgement and time range together", () => {
    const a = (id: string, severity: Alert["severity"], timestamp: number, acknowledged: boolean): Alert => ({
      id, ruleId: "r", ruleName: "n", timestamp, severity, metricValue: 0, acknowledged,
      acknowledgedAt: null, acknowledgedBy: null,
    });
    const alerts = [
      a("1", "critical", 10, false),
      a("2", "critical", 50, false),
      a("3", "warning", 50, false),
      a("4", "critical", 50, true),
    ];
    const result = filterAlerts(alerts, {
      severities: ["critical"],
      acknowledged: false,
      timeRange: { start: 20, end: 100 },
    });
    expect(result.map((x) => x.id)).toEqual(["2"]);
  });

  it("counts alerts per severity", () => {
    const alerts = [evaluateRule(baseRule, metrics, NOW)!, evaluateRule({ ...baseRule, severity: "warning" }, metrics, NOW)!];
    expect(countAlertsBySeverity(alerts)).toEqual({ critical: 1, warning: 1, informational: 0 });
  });

  it("keeps only the latest alert per rule", () => {
    const first = evaluateRule(baseRule, metrics, NOW)!;
    const second = evaluateRule(baseRule, metrics, NOW + 1000)!;
    expect(getLatestAlertPerRule([first, second])).toEqual([second]);
  });

  it("trims alerts older than the retention window", () => {
    const old = evaluateRule(baseRule, metrics, NOW - 10_000)!;
    const fresh = evaluateRule(baseRule, metrics, NOW)!;
    expect(trimAlertHistory([old, fresh], 5_000, NOW)).toEqual([fresh]);
  });
});

import { describe, expect, it } from "vitest";
import { computeBackoffDelay } from "@/lib/telemetry/backoff";

// Property 2: delay == min(1000 * 2^N, 30000) for every attempt N >= 0.
describe("computeBackoffDelay", () => {
  it("matches min(1000 * 2^N, 30000) for attempts 0..50", () => {
    for (let n = 0; n <= 50; n++) {
      expect(computeBackoffDelay(n, 30_000)).toBe(Math.min(1000 * 2 ** n, 30_000));
    }
  });

  it("never exceeds the 30 second maximum by default", () => {
    expect(computeBackoffDelay(100)).toBe(30_000);
  });

  it("starts at one second", () => {
    expect(computeBackoffDelay(0)).toBe(1000);
  });
});

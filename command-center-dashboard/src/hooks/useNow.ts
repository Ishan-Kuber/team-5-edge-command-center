import { useEffect, useState } from "react";

/**
 * Current time that refreshes on an interval. Use it instead of calling
 * Date.now() during render, so renders stay pure and time-based views
 * update on a predictable cadence.
 */
export function useNow(intervalMs: number = 1_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(timer);
  }, [intervalMs]);
  return now;
}

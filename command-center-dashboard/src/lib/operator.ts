/**
 * Operator identity recorded on acknowledged alerts (Requirement 8.2).
 * Stored in this browser only; there is no central user directory yet.
 */
export const OPERATOR_STORAGE_KEY = "command-center-operator";
export const DEFAULT_OPERATOR_ID = "dashboard-operator";
const MAX_OPERATOR_LENGTH = 64;

export function sanitizeOperatorId(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, MAX_OPERATOR_LENGTH);
}

export function getOperatorId(): string {
  if (typeof window === "undefined") return DEFAULT_OPERATOR_ID;
  try {
    const stored = window.localStorage.getItem(OPERATOR_STORAGE_KEY);
    const cleaned = stored ? sanitizeOperatorId(stored) : "";
    return cleaned || DEFAULT_OPERATOR_ID;
  } catch {
    return DEFAULT_OPERATOR_ID;
  }
}

export function setOperatorId(value: string): string {
  const cleaned = sanitizeOperatorId(value) || DEFAULT_OPERATOR_ID;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(OPERATOR_STORAGE_KEY, cleaned);
    } catch {
      // Storage may be full or disabled; the in-memory value still applies.
    }
  }
  return cleaned;
}

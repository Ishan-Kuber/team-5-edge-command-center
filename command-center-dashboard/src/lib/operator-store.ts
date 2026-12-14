import { getOperatorId, OPERATOR_STORAGE_KEY, DEFAULT_OPERATOR_ID } from "@/lib/operator";

/** useSyncExternalStore adapters for the operator name (SSR-safe). */
export function subscribeOperator(onChange: () => void): () => void {
  const handler = (event: StorageEvent) => {
    if (event.key === OPERATOR_STORAGE_KEY) onChange();
  };
  window.addEventListener("storage", handler);
  return () => window.removeEventListener("storage", handler);
}

export const operatorServerSnapshot = (): string => DEFAULT_OPERATOR_ID;
export const operatorClientSnapshot = (): string => getOperatorId();

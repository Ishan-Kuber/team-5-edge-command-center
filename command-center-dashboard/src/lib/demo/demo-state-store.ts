import { create } from "zustand";

export type DemoConnectionStatus = "idle" | "attempting" | "failed";

interface DemoState {
  isDemoActive: boolean;
  demoElapsedSeconds: number;
  demoConnectionStatus: DemoConnectionStatus;
  demoNoticeDismissed: boolean;
  mockIntervalMs: number;
  reconnectDelaySeconds: number;
  failureDelaySeconds: number;
  lastSimulatedRetryAt: number | null;

  setDemoActive: (active: boolean) => void;
  toggleDemo: () => void;
  tickDemoTimer: () => void;
  retryDemoSimulation: () => void;
  dismissDemoNotice: () => void;
  setMockIntervalMs: (intervalMs: number) => void;
}

export const useDemoStore = create<DemoState>((set) => ({
  isDemoActive: true,
  demoElapsedSeconds: 0,
  demoConnectionStatus: "idle",
  demoNoticeDismissed: false,
  mockIntervalMs: 1500,
  reconnectDelaySeconds: 30,
  failureDelaySeconds: 60,
  lastSimulatedRetryAt: null,

  setDemoActive: (active) =>
    set({
      isDemoActive: active,
      demoElapsedSeconds: 0,
      demoConnectionStatus: active ? "idle" : "idle",
      demoNoticeDismissed: false,
    }),

  toggleDemo: () =>
    set((state) => ({
      isDemoActive: !state.isDemoActive,
      demoElapsedSeconds: 0,
      demoConnectionStatus: "idle",
      demoNoticeDismissed: false,
    })),

  tickDemoTimer: () =>
    set((state) => {
      if (!state.isDemoActive) return state;

      const nextElapsed = state.demoElapsedSeconds + 1;
      let nextStatus: DemoConnectionStatus = state.demoConnectionStatus;

      if (nextElapsed >= state.failureDelaySeconds) {
        nextStatus = "failed";
      } else if (nextElapsed >= state.reconnectDelaySeconds) {
        nextStatus = "attempting";
      } else {
        nextStatus = "idle";
      }

      return {
        demoElapsedSeconds: nextElapsed,
        demoConnectionStatus: nextStatus,
      };
    }),

  retryDemoSimulation: () =>
    set({
      demoElapsedSeconds: 0,
      demoConnectionStatus: "attempting",
      demoNoticeDismissed: false,
      lastSimulatedRetryAt: Date.now(),
    }),

  dismissDemoNotice: () => set({ demoNoticeDismissed: true }),

  setMockIntervalMs: (intervalMs) => set({ mockIntervalMs: intervalMs }),
}));


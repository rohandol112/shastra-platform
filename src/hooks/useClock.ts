import { useSyncExternalStore } from "react";

type Primitive = string | number | boolean | null;

const TICK_MS = 1000;

function subscribeToTicks(onTick: () => void) {
  const interval = setInterval(onTick, TICK_MS);
  return () => clearInterval(interval);
}

export function useClock<T extends Primitive>(select: (now: number) => T): T {
  return useSyncExternalStore(subscribeToTicks, () => select(Date.now()));
}

export function useHasPassed(date: string | null | undefined) {
  return useClock((now) => !!date && new Date(date).getTime() <= now);
}

export function useSecondsUntil(date: string) {
  return useClock((now) => {
    const remainingMs = new Date(date).getTime() - now;
    return remainingMs <= 0 ? null : Math.floor(remainingMs / 1000);
  });
}

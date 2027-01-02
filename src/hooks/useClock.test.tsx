import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useHasPassed, useSecondsUntil } from "./useClock";

const inSeconds = (seconds: number) => new Date(Date.now() + seconds * 1000).toISOString();

describe("useClock", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date("2027-01-01T00:00:00Z") });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("counts down and ends with null", () => {
    const { result } = renderHook(({ date }) => useSecondsUntil(date), {
      initialProps: { date: inSeconds(3) },
    });
    expect(result.current).toBe(3);
    act(() => vi.advanceTimersByTime(2000));
    expect(result.current).toBe(1);
    act(() => vi.advanceTimersByTime(1000));
    expect(result.current).toBeNull();
  });

  it("flips when the date passes and re-renders only then", () => {
    let renders = 0;
    const date = inSeconds(5);
    const { result } = renderHook(() => {
      renders += 1;
      return useHasPassed(date);
    });
    act(() => vi.advanceTimersByTime(4000));
    expect(result.current).toBe(false);
    expect(renders).toBe(1);
    act(() => vi.advanceTimersByTime(1000));
    expect(result.current).toBe(true);
  });

  it("treats a missing date as not passed", () => {
    expect(renderHook(() => useHasPassed(undefined)).result.current).toBe(false);
  });
});

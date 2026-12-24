import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useAppUpdate } from "./useAppUpdate";

// The worker as the plugin hands it over. When to ask and when to reload are `updateChecks` and `applyUpdate` (tested
// there); here, that the hook joins them to the real worker.
const sw = vi.hoisted(() => ({
  needRefresh: false,
  update: vi.fn(async () => {}),
  registered: undefined as ((url: string, r: unknown) => void) | undefined,
}));
vi.mock("virtual:pwa-register/react", () => ({
  useRegisterSW: (options: { onRegisteredSW: (url: string, r: unknown) => void }) => {
    sw.registered = options.onRegisteredSW;
    return { needRefresh: [sw.needRefresh, () => {}], updateServiceWorker: sw.update };
  },
}));

const HOUR = 60 * 60 * 1000;
let container: EventTarget;

beforeEach(() => {
  vi.useFakeTimers();
  sw.needRefresh = false;
  sw.update.mockClear();
  container = new EventTarget();
  Object.defineProperty(navigator, "serviceWorker", { value: container, configurable: true });
});
afterEach(() => {
  vi.useRealTimers();
  delete (navigator as unknown as { serviceWorker?: unknown }).serviceWorker;
});

describe("useAppUpdate", () => {
  it("says there is a new version only when one is waiting", () => {
    const { result, rerender } = renderHook(() => useAppUpdate());
    expect(result.current.needRefresh).toBe(false);
    sw.needRefresh = true;
    rerender();
    expect(result.current.needRefresh).toBe(true);
  });

  it("asks for a new version every hour the app stays open, and stops when it closes", () => {
    const ask = vi.fn(async () => {});
    const { unmount } = renderHook(() => useAppUpdate());
    act(() => sw.registered!("/sw.js", { update: ask }));
    expect(ask).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(2 * HOUR + 1000));
    expect(ask).toHaveBeenCalledTimes(2);
    unmount();
    vi.advanceTimersByTime(3 * HOUR);
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it("an ask that fails is quiet, and the next hour asks again", async () => {
    const ask = vi.fn(async () => {
      throw new Error("offline");
    });
    renderHook(() => useAppUpdate());
    act(() => sw.registered!("/sw.js", { update: ask }));
    // An unhandled rejection here would fail the run.
    await act(async () => void (await vi.advanceTimersByTimeAsync(2 * HOUR + 1000)));
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it("no worker (registration refused): nothing is asked and nothing breaks", () => {
    const { result } = renderHook(() => useAppUpdate());
    act(() => sw.registered!("/sw.js", undefined));
    act(() => void vi.advanceTimersByTime(2 * HOUR));
    expect(result.current.needRefresh).toBe(false);
  });

  it("taking the new version listens for the handover before it lets the new worker in", () => {
    const order: string[] = [];
    container.addEventListener = ((type: string) => void order.push(`listen:${type}`)) as typeof container.addEventListener;
    sw.update.mockImplementationOnce(async () => void order.push("release"));
    const { result } = renderHook(() => useAppUpdate());
    act(() => result.current.apply());
    expect(order).toEqual(["listen:controllerchange", "release"]);
    expect(sw.update).toHaveBeenCalledWith(true);
  });

  it("a browser without service workers can still press Refresh", () => {
    delete (navigator as unknown as { serviceWorker?: unknown }).serviceWorker;
    const { result } = renderHook(() => useAppUpdate());
    expect(() => act(() => result.current.apply())).not.toThrow();
    expect(sw.update).toHaveBeenCalledTimes(1);
  });
});

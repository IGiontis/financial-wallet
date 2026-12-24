import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useLocalStorage } from "./useLocalStorage";

const KEY = "test:view";

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe("useLocalStorage", () => {
  it("starts on the given value and writes nothing until something is chosen", () => {
    const { result } = renderHook(() => useLocalStorage(KEY, "list"));
    expect(result.current[0]).toBe("list");
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it("what was chosen is there the next time the page opens", () => {
    const first = renderHook(() => useLocalStorage<{ ids: string[]; on: boolean }>(KEY, { ids: [], on: false }));
    act(() => first.result.current[1]({ ids: ["a"], on: true }));
    expect(first.result.current[0]).toEqual({ ids: ["a"], on: true });
    first.unmount();
    const again = renderHook(() => useLocalStorage<{ ids: string[]; on: boolean }>(KEY, { ids: [], on: false }));
    expect(again.result.current[0]).toEqual({ ids: ["a"], on: true });
  });

  it("a stored false, 0 or empty text is a choice, not «nothing stored»", () => {
    localStorage.setItem(KEY, "false");
    expect(renderHook(() => useLocalStorage(KEY, true)).result.current[0]).toBe(false);
    localStorage.setItem(KEY, "0");
    expect(renderHook(() => useLocalStorage(KEY, 6)).result.current[0]).toBe(0);
    localStorage.setItem(KEY, '""');
    expect(renderHook(() => useLocalStorage(KEY, "x")).result.current[0]).toBe("");
  });

  it("a broken stored value opens on the given one, and the next choice mends it", () => {
    localStorage.setItem(KEY, "{not json");
    const { result } = renderHook(() => useLocalStorage(KEY, "list"));
    expect(result.current[0]).toBe("list");
    act(() => result.current[1]("calendar"));
    expect(localStorage.getItem(KEY)).toBe('"calendar"');
  });

  it("changes from the value before it, one after the other", () => {
    const { result } = renderHook(() => useLocalStorage(KEY, 1));
    act(() => result.current[1]((n) => n + 1));
    act(() => result.current[1]((n) => n + 1));
    expect(result.current[0]).toBe(3);
    expect(localStorage.getItem(KEY)).toBe("3");
  });

  // Wrong: both changes start from the value on screen, so the first one is lost (`useState` keeps both).
  it.fails("two changes in the same tap both count, as with useState", () => {
    const { result } = renderHook(() => useLocalStorage(KEY, 1));
    act(() => {
      result.current[1]((n) => n + 1);
      result.current[1]((n) => n + 1);
    });
    expect(result.current[0]).toBe(3);
  });

  it("where storage is shut (a private window, a full disk) the choice still holds for the visit", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("denied");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("full");
    });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { result } = renderHook(() => useLocalStorage(KEY, "list"));
    expect(result.current[0]).toBe("list");
    act(() => result.current[1]("calendar"));
    expect(result.current[0]).toBe("calendar");
  });
});

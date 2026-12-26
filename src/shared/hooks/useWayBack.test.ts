import { describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { announceSaved } from "../feedback/saveFeedback";
import { useWayBack } from "./useWayBack";

const mount = (collection = "bills") => renderHook(() => useWayBack(collection));

describe("useWayBack — cancelled, the window before comes back", () => {
  it("opens again the window it was left for, once", () => {
    const { result } = mount();
    const reopen = vi.fn();
    result.current.from(reopen);
    result.current.back();
    result.current.back();
    expect(reopen).toHaveBeenCalledTimes(1);
  });

  it("goes back one window at a time: details → payment → final bill", () => {
    const { result } = mount();
    const seen: string[] = [];
    result.current.from(() => seen.push("details"));
    result.current.from(() => seen.push("payment"));
    result.current.back();
    expect(seen).toEqual(["payment"]);
    result.current.back();
    expect(seen).toEqual(["payment", "details"]);
  });

  it("nothing comes back when it was opened from the page itself", () => {
    const { result } = mount();
    result.current.from(undefined);
    expect(() => result.current.back()).not.toThrow();
  });

  it("nor once the work is done: a delete says so, a save is heard", () => {
    const { result } = mount();
    const reopen = vi.fn();
    result.current.from(reopen);
    result.current.done();
    result.current.back();
    result.current.from(reopen);
    act(() => announceSaved("bills", "b1"));
    result.current.back();
    expect(reopen).not.toHaveBeenCalled();
  });

  it("a save of something else on the way (a new category) does not lose it", () => {
    const { result } = mount();
    const reopen = vi.fn();
    result.current.from(reopen);
    act(() => announceSaved("categories", "c1"));
    result.current.back();
    expect(reopen).toHaveBeenCalledTimes(1);
  });
});

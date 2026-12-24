import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { NARROW_QUERY, useNarrowScreen } from "./useNarrowScreen";

// A screen whose width can be set; `quiet` = an engine that does not fire the media listener on a rotation.
const original = window.matchMedia;
let width = 1024;
let mediaListeners = new Set<() => void>();

const matches = (query: string) => width <= Number(/max-width:\s*([\d.]+)px/.exec(query)![1]);

function resizeTo(next: number, { quiet = false } = {}) {
  width = next;
  act(() => {
    if (!quiet) mediaListeners.forEach((l) => l());
    if (quiet) window.dispatchEvent(new Event("resize"));
  });
}

beforeEach(() => {
  width = 1024;
  mediaListeners = new Set();
  window.matchMedia = ((query: string) => ({
    get matches() {
      return matches(query);
    },
    media: query,
    addEventListener: (_: string, l: () => void) => mediaListeners.add(l),
    removeEventListener: (_: string, l: () => void) => mediaListeners.delete(l),
  })) as unknown as typeof window.matchMedia;
});
afterEach(() => {
  window.matchMedia = original;
});

describe("useNarrowScreen", () => {
  it.each([
    [320, true],
    [575, true],
    [576, false],
    [1366, false],
  ])("at %ipx: narrow = %s", (px, narrow) => {
    width = px;
    expect(renderHook(() => useNarrowScreen()).result.current).toBe(narrow);
  });

  it("follows the screen as it is turned or resized", () => {
    const { result } = renderHook(() => useNarrowScreen());
    resizeTo(390);
    expect(result.current).toBe(true);
    resizeTo(844);
    expect(result.current).toBe(false);
  });

  it("follows it too where only «resize» is heard", () => {
    const { result } = renderHook(() => useNarrowScreen());
    resizeTo(390, { quiet: true });
    expect(result.current).toBe(true);
  });

  it("measures another width when asked to, and answers for the new one when that changes", () => {
    width = 700;
    const { result, rerender } = renderHook(({ query }) => useNarrowScreen(query), { initialProps: { query: NARROW_QUERY } });
    expect(result.current).toBe(false);
    rerender({ query: "(max-width: 767.98px)" });
    expect(result.current).toBe(true);
  });

  it("lets go of the screen when the page closes", () => {
    const { unmount } = renderHook(() => useNarrowScreen());
    expect(mediaListeners.size).toBe(1);
    unmount();
    expect(mediaListeners.size).toBe(0);
  });
});

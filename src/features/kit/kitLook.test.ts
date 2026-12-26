import { describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { frameAddress, lookOf, LOOKS, useWornLook, WIDTHS } from "./kitLook";

const own = { colour: "blue", theme: "light" } as const;
const worn = () => [document.documentElement.getAttribute("data-nav-style"), document.documentElement.getAttribute("data-bs-theme")];

describe("the kit page's look", () => {
  it("is eight in all: two colourways, day and night, phone and computer", () => {
    expect(new Set(LOOKS.map(({ colour, theme }) => `${colour} ${theme}`)).size * Object.keys(WIDTHS).length).toBe(8);
  });

  it("comes from the address, and where that says nothing (or nonsense) it is the reader's own", () => {
    expect(lookOf(new URLSearchParams("colour=gold&theme=dark"), own)).toEqual({ colour: "gold", theme: "dark" });
    expect(lookOf(new URLSearchParams("theme=dark"), own)).toEqual({ colour: "blue", theme: "dark" });
    expect(lookOf(new URLSearchParams("colour=pink&theme=system"), own)).toEqual(own);
  });

  it("goes to a frame and back whole", () => {
    for (const look of LOOKS) {
      const params = new URL(frameAddress("cards", look), "http://x").searchParams;
      expect(lookOf(params, own)).toEqual(look);
      expect(params.get("tab")).toBe("cards");
    }
  });

  it("is worn by the page only: nothing is saved, it holds when the app puts the reader's own back, and it goes with the page", async () => {
    localStorage.clear();
    const save = vi.spyOn(Storage.prototype, "setItem");
    const { rerender, unmount } = renderHook(({ look }) => useWornLook(look, own), { initialProps: { look: LOOKS[3] } });
    expect(worn()).toEqual(["gold", "dark"]);

    document.documentElement.setAttribute("data-bs-theme", "light");
    await vi.waitFor(() => expect(worn()).toEqual(["gold", "dark"]));

    rerender({ look: LOOKS[1] });
    expect(worn()).toEqual(["blue", "dark"]);
    unmount();
    expect(worn()).toEqual(["blue", "light"]);
    expect(save).not.toHaveBeenCalled();
    save.mockRestore();
  });
});

import { afterEach, describe, expect, it } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { announceSaved } from "../../../shared/feedback/saveFeedback";
import { useGoalFlash } from "./useGoalFlash";

// A save lights the goal it was about, once, whichever of the two lists announced it.

const show = (ids: string[]) => renderHook(({ list }) => useGoalFlash(list), { initialProps: { list: ids } });
const lights = (classes: string) => classes.split(" ").filter((c) => /flash/.test(c));

afterEach(() => {
  document.body.innerHTML = "";
});

describe("which goal lights", () => {
  it("none before a save", () => {
    const { result } = show(["trip", "car"]);
    expect(lights(result.current("trip", "card"))).toEqual([]);
  });

  it.each(["investmentGoals", "investmentContributions"])("the one saved in %s, as a ring on a card and a wash on a row", async (collection) => {
    const { result } = show(["trip", "car"]);
    act(() => announceSaved(collection, "trip"));
    await waitFor(() => expect(lights(result.current("trip", "card"))).toEqual(["card-flash"]));
    expect(lights(result.current("trip", "row"))).toEqual(["row-flash"]);
    expect(lights(result.current("car", "card"))).toEqual([]);
  });

  it("a new goal, whose id its form never knew: the one that appears, lit as new", async () => {
    const { result, rerender } = show(["trip", "car"]);
    act(() => announceSaved("investmentGoals"));
    rerender({ list: ["trip", "car", "laptop"] });
    await waitFor(() => expect(lights(result.current("laptop", "card"))).toEqual(["card-flash", "flash-new"]));
    expect(lights(result.current("trip", "card"))).toEqual([]);
  });

  it("both at once light it once", async () => {
    const { result } = show(["trip"]);
    act(() => {
      announceSaved("investmentGoals", "trip");
      announceSaved("investmentContributions", "trip");
    });
    await waitFor(() => expect(lights(result.current("trip", "row"))).toEqual(["row-flash"]));
  });

  it("another list's save lights nothing", async () => {
    const { result } = show(["trip"]);
    act(() => announceSaved("transactions", "trip"));
    // Longer than a light takes to come on.
    await act(() => new Promise((done) => setTimeout(done, 600)));
    expect(lights(result.current("trip", "card"))).toEqual([]);
  });
});

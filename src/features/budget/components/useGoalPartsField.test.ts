import { describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import type { GoalPart } from "../../../shared/types/IndexTypes";
import type { GoalPartDraft } from "../goalParts";
import { useGoalPartsField } from "./useGoalPartsField";

// «One amount | Parts»: what the target follows, when it may be saved, and what counts as a change.

const HOUSE: GoalPart = { id: "house", label: "House", min: 150, max: 200 };
const LIFT: GoalPart = { id: "lift", label: "Lift", min: 50, max: 90.5 };
const draft = (id: string, label: string, min: string, max: string): GoalPartDraft => ({ id, label, min, max });

const open = (initial?: GoalPart[]) => {
  const onTarget = vi.fn<(amount: number | "") => void>();
  const { result } = renderHook(() => useGoalPartsField(initial, onTarget));
  return { field: result, onTarget };
};

describe("the target", () => {
  it("follows the parts' «to» as they are typed, and is empty while there is none", () => {
    const { field, onTarget } = open();
    act(() => field.current.choose(true));
    expect(onTarget).toHaveBeenLastCalledWith("");
    // 200 + 90,5 with a comma, as people type it.
    act(() => field.current.setDrafts([draft("a", "House", "150", "200"), draft("b", "Lift", "", "90,5")]));
    expect(onTarget).toHaveBeenLastCalledWith(290.5);
    // A part with no name is not kept, so it is not counted either.
    act(() => field.current.setDrafts([draft("a", "House", "150", "200"), draft("b", "", "", "90,5")]));
    expect(onTarget).toHaveBeenLastCalledWith(200);
  });

  it("is the parts' again when they are chosen back, and is left alone when one amount is chosen", () => {
    const { field, onTarget } = open([HOUSE, LIFT]);
    act(() => field.current.choose(false));
    expect(onTarget).not.toHaveBeenCalled();
    act(() => field.current.choose(true));
    expect(onTarget).toHaveBeenCalledExactlyOnceWith(290.5);
  });
});

describe("whether it can be saved", () => {
  const check = (drafts?: GoalPartDraft[]) => {
    const { field } = open();
    act(() => field.current.choose(true));
    if (drafts) act(() => field.current.setDrafts(drafts));
    let ok: boolean | undefined;
    act(() => {
      ok = field.current.check();
    });
    return { ok, showErrors: field.current.showErrors };
  };

  it("one amount: always, the form checks that itself", () => {
    const { field } = open();
    expect(field.current.check()).toBe(true);
    expect(field.current.showErrors).toBe(false);
  });

  it("whole parts, with an empty row left at the end: yes", () => {
    expect(check([draft("a", "House", "150", "200"), draft("b", "", "", "")])).toEqual({ ok: true, showErrors: false });
  });

  it.each([
    ["no part at all", undefined],
    ["one with no «to»", [draft("a", "House", "150", "200"), draft("b", "Lift", "50", "")]],
    ["one with no name", [draft("a", "House", "150", "200"), draft("b", "", "", "90")]],
    ["«from» above «to»", [draft("a", "House", "250", "200")]],
  ])("%s: no, and the faults show", (_what, drafts) => {
    expect(check(drafts)).toEqual({ ok: false, showErrors: true });
  });
});

describe("what counts as a change", () => {
  const changed = (initial: GoalPart[] | undefined, edit: (field: ReturnType<typeof useGoalPartsField>) => void) => {
    const { field } = open(initial);
    expect(field.current.dirty).toBe(false);
    act(() => edit(field.current));
    return field.current.dirty;
  };

  it("the choice itself, either way", () => {
    expect(changed(undefined, (f) => f.choose(true))).toBe(true);
    expect(changed([HOUSE], (f) => f.choose(false))).toBe(true);
  });

  it("a figure, a name, the order, one more", () => {
    expect(changed([HOUSE], (f) => f.setDrafts([draft("house", "House", "150", "210")]))).toBe(true);
    expect(changed([HOUSE], (f) => f.setDrafts([draft("house", "Home", "150", "200")]))).toBe(true);
    expect(changed([HOUSE, LIFT], (f) => f.setDrafts([...f.drafts].reverse()))).toBe(true);
    expect(changed([HOUSE], (f) => f.setDrafts([...f.drafts, draft("x", "Food", "", "50")]))).toBe(true);
  });

  it("not the same parts written another way", () => {
    expect(changed([HOUSE], (f) => f.setDrafts([draft("new-id", " House ", "150.00", "200,0"), draft("x", "", "", "")]))).toBe(false);
  });
});

it("goes back to what it opened with", () => {
  const { field } = open([HOUSE]);
  act(() => field.current.setDrafts([draft("a", "", "", "5")]));
  act(() => void field.current.check());
  act(() => field.current.choose(false));
  act(() => field.current.reset());
  expect(field.current).toMatchObject({ usingParts: true, showErrors: false, dirty: false, parts: [HOUSE] });
});

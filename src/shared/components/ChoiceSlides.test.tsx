import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChoiceSlides } from "./ChoiceSlides";

// As the build names them: a group `composes` the mark's style, so its class is two names.
vi.mock("../css/Segmented.module.css", () => ({ default: { group: "seg slides", item: "item", active: "active", owe: "owe", lend: "lend" } }));
vi.mock("../css/ViewSwitch.module.css", () => ({ default: { switch: "switch slides", option: "option", on: "on" } }));

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const Page = ({ chosen, kind = "seg" }: { chosen: number[]; kind?: "seg" | "switch" }) => (
  <>
    <ChoiceSlides />
    <div data-testid="group" className={`${kind} slides mb-3`}>
      {[0, 1, 2].map((i) => (
        <button key={i} className={`item ${chosen.includes(i) ? (kind === "seg" ? "active" : "on") : ""}`} />
      ))}
    </div>
  </>
);

describe("the mark under a choice", () => {
  it.each(["seg", "switch"] as const)("is placed in a %s, still at first and sliding from then on", async (kind) => {
    const { getByTestId } = render(<Page chosen={[1]} kind={kind} />);
    const group = getByTestId("group");
    expect(group.dataset.slide).toBe("still");
    expect(group.style.getPropertyValue("--slide-w")).toBe("0px");
    await act(() => vi.advanceTimersByTimeAsync(60));
    expect(group.dataset.slide).toBe("on");
  });

  it("goes where several are chosen, or none", async () => {
    const { getByTestId, rerender } = render(<Page chosen={[1]} />);
    rerender(<Page chosen={[0, 1]} />);
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(getByTestId("group").dataset.slide).toBeUndefined();
    rerender(<Page chosen={[2]} />);
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(getByTestId("group").dataset.slide).toBe("still");
    rerender(<Page chosen={[]} />);
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(getByTestId("group").dataset.slide).toBeUndefined();
  });
});

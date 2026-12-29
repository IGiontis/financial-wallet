import { expect, it } from "vitest";
import { render } from "@testing-library/react";
import { SkeletonForm, SkeletonRows, SkeletonTitle } from "./Skeletons";

// Only looks. The one promise: as many rows and fields as are asked for, so the page does not jump when they come.
const bars = (box: HTMLElement) => box.querySelectorAll(".react-loading-skeleton").length;
/** The skeleton's own filler is a zero-width mark. */
const words = (box: HTMLElement) => box.textContent!.replace(/\u200c/g, "");

it.each([{}, { sub: false }, { track: true }])("holds the place of as many rows as it is asked for, and says no words: %o", (look) => {
  const { container } = render(<SkeletonRows count={7} {...look} />);
  expect(container.firstElementChild!.children).toHaveLength(7);
  expect(words(container)).toBe("");
});

it("a title says its own words where they are known, and leaves the figure a bar", () => {
  const known = render(<SkeletonTitle title="Owed to me" value />);
  expect(words(known.container)).toBe("Owed to me");
  expect(bars(known.container)).toBe(1);
  expect(bars(render(<SkeletonTitle value />).container)).toBe(2);
});

it("a form keeps a label and a field for each question, and a mark for each step", () => {
  expect(bars(render(<SkeletonForm fields={3} />).container)).toBe(6);
  expect(bars(render(<SkeletonForm fields={2} steps={4} />).container)).toBe(4 + 4);
});

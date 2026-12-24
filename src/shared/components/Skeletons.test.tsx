import { expect, it } from "vitest";
import { render } from "@testing-library/react";
import { SkeletonRows, SkeletonTable } from "./Skeletons";

// Only looks. The one promise: as many rows as are asked for, so the page does not jump when they come.
it("holds the place of as many rows as it is asked for, and says no words", () => {
  const rows = render(<SkeletonRows count={7} />);
  expect(rows.container.firstElementChild!.children).toHaveLength(7);
  // The skeleton's own filler is a zero-width mark.
  expect(rows.container.textContent!.replace(/\u200c/g, "")).toBe("");
  const table = render(<SkeletonTable columns={3} rows={5} />);
  expect(table.container.querySelectorAll(".react-loading-skeleton")).toHaveLength(3 + 3 * 5);
});

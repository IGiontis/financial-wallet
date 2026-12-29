import { beforeAll, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../i18n";
import { PageSummary, PageSummarySkeleton } from "./PageSummary";

// «Σύνοψη» of Bills and Income: the month, two tiles, the year ahead — and its skeleton in the same order.

const months = Array.from({ length: 12 }, (_, i) => ({ start: new Date(2027, i, 1), total: 100, title: `M${i + 1}` }));
const show = (month: Partial<Parameters<typeof PageSummary>[0]["month"]> = {}) =>
  render(
    <PageSummary
      month={{ title: "Left to pay", name: "December", amount: "€140", of: "of €632", tone: "expense", donePct: 77.6, barLabel: "Paid so far", onOpen: () => {}, openLabel: "Open", ...month }}
      tiles={[{ label: "January", value: "€560" }, { label: "Usual month", value: "€590" }]}
      ahead={{ title: "Next 12 months", total: "€7,080", months, formatCurrency: (n) => `€${n}`, onOpen: () => {} }}
    />,
  );
/** The blocks from top to bottom. */
const blocks = (box: Element) => [...box.querySelector("[class*=_summary_]")!.children].map((el) => el.className);

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

it("says how much of the month is done, never past the end of the bar", () => {
  show();
  const line = screen.getByRole("progressbar", { name: "Paid so far" });
  expect(line).toHaveAttribute("aria-valuenow", "78");
  expect(line.firstElementChild).toHaveStyle({ width: "77.6%" });
  show({ barLabel: "Over", donePct: 130 });
  expect(screen.getByRole("progressbar", { name: "Over" }).firstElementChild).toHaveStyle({ width: "100%" });
});

it("the line under the month opens what it speaks of", async () => {
  const onOpen = vi.fn();
  show({ line: { text: "2 late", amount: "€90", late: true, onOpen } });
  await userEvent.click(screen.getByRole("button", { name: /2 late/ }));
  expect(onOpen).toHaveBeenCalledOnce();
});

it("while the records come: the same blocks in the same order, the words that are known, no figure", () => {
  const real = show();
  const waiting = render(<PageSummarySkeleton name="December" titles={{ tiles: ["January", "Usual month"], ahead: "Next 12 months" }} />);
  expect(blocks(waiting.container)).toEqual(blocks(real.container));
  for (const words of ["December", "January", "Usual month", "Next 12 months"]) expect(waiting.container).toHaveTextContent(words);
  expect(waiting.container).not.toHaveTextContent("€");
});

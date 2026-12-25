import { describe, it, expect, vi, beforeAll, afterEach } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../../i18n";
import { ChartCard } from "./ChartCard";

// The shell of every chart card: its figure, its eye, and the drawing once it is near.

beforeAll(async () => {
  await i18n.changeLanguage("en");
});
afterEach(() => vi.unstubAllGlobals());

const card = (props: Partial<Parameters<typeof ChartCard>[0]> = {}) => (
  <ChartCard title="Pace" hint="Day by day" value="€12.00" footer={<p>the key</p>} toolbar={<button>pick</button>} {...props}>
    <p>the drawing</p>
  </ChartCard>
);
const eye = () => screen.queryByRole("button", { name: /details|Expand|bigger|full/i });

describe("a chart card", () => {
  it("shows its title, figure, drawing and key, the figure in the colour of its direction", () => {
    render(card({ valueTone: "expense" }));
    expect(screen.getByRole("heading", { level: 3, name: "Pace" })).toBeInTheDocument();
    expect(screen.getByText("Day by day")).toBeInTheDocument();
    expect(screen.getByText("€12.00").style.color).toBe("var(--color-expense-text)");
    expect(screen.getByText("the drawing")).toBeInTheDocument();
    expect(screen.getByText("the key")).toBeInTheDocument();
  });

  it("empty: the words in place of the drawing, nothing to open, and the picker still there to change it back", () => {
    render(card({ empty: "Nothing yet", details: { content: <p>the figures</p> } }));
    expect(screen.getByText("Nothing yet")).toBeInTheDocument();
    expect(screen.queryByText("the drawing")).toBeNull();
    expect(screen.queryByText("the key")).toBeNull();
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["pick"]);
  });

  it("the eye opens the figures, with their own hint and without the card's key", async () => {
    render(card({ details: { content: <p>the figures</p>, hint: "How to read it" } }));
    expect(screen.queryByText("the figures")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Pace: details" }));
    const sheet = within(screen.getByRole("dialog"));
    expect(sheet.getByText("the figures")).toBeInTheDocument();
    expect(sheet.getByText("How to read it")).toBeInTheDocument();
    expect(sheet.queryByText("the key")).toBeNull();
    expect(sheet.queryByText("the drawing")).toBeNull();
  });

  it("with no figures of its own, the eye opens the same drawing, key and hint", async () => {
    render(card());
    await userEvent.click(screen.getByRole("button", { name: i18n.t("analytics.expandChart") }));
    const sheet = within(screen.getByRole("dialog"));
    for (const words of ["the drawing", "the key", "Day by day"]) expect(sheet.getByText(words)).toBeInTheDocument();
  });

  it("a card a bigger box would not help has no eye", () => {
    render(card({ zoomable: false }));
    expect(eye()).toBeNull();
    expect(screen.getAllByRole("button")).toHaveLength(1);
  });

  it("draws only once it comes near the screen; a list draws at once", async () => {
    let near: (entries: { isIntersecting: boolean }[]) => void = () => {};
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(callback: typeof near) {
          near = callback;
        }
        observe() {}
        disconnect() {}
      },
    );
    const { unmount } = render(card());
    expect(screen.queryByText("the drawing")).toBeNull();
    expect(document.querySelector(".react-loading-skeleton")).toBeInTheDocument();
    await act(async () => near([{ isIntersecting: false }]));
    expect(screen.queryByText("the drawing")).toBeNull();
    await act(async () => near([{ isIntersecting: true }]));
    expect(screen.getByText("the drawing")).toBeInTheDocument();
    unmount();

    render(card({ auto: true }));
    expect(screen.getByText("the drawing")).toBeInTheDocument();
  });
});

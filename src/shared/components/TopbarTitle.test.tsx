import { describe, it, expect } from "vitest";
import { useState } from "react";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { PageHeader } from "./PageHeader";
import { TopbarTitleSlot } from "./TopbarTitle";

// R72 (owner's «Α», 2026-12-15): signed in, the page's title is drawn in the top bar; the band keeps
// the rest, and its h1 stays for screen readers. Without the bar's place (the demo) nothing moves.

function WithBar({ tabs = false }: { tabs?: boolean }) {
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  return (
    <MemoryRouter initialEntries={["/bills"]}>
      <div data-testid="bar" ref={setSlot} />
      <TopbarTitleSlot.Provider value={slot}>
        <PageHeader title="Πάγια" subtitle="Επαναλαμβανόμενες πληρωμές" addLabel="Νέο πάγιο" onAdd={() => {}}>
          {tabs && <nav aria-label="Πάγια">tabs</nav>}
        </PageHeader>
      </TopbarTitleSlot.Provider>
    </MemoryRouter>
  );
}

describe("the page's title in the top bar", () => {
  it("is drawn in the bar, with the h1 kept in the band for screen readers", () => {
    render(<WithBar />);
    expect(screen.getByTestId("bar")).toHaveTextContent("Πάγια");
    const heading = screen.getByRole("heading", { level: 1, name: "Πάγια" });
    expect(heading).toHaveClass("visually-hidden");
    // One heading, not two: the bar's copy is hidden from screen readers.
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });

  // R73 (owner, 2026-12-15): a slim band — the page's icon and the description left, the «Νέα» pill and the tabs right.
  it("draws a slim band: the description, then the page's add as a pill, then the tabs", () => {
    render(<WithBar tabs />);
    expect(screen.getByRole("navigation", { name: "Πάγια" })).toBeInTheDocument();
    expect(screen.getByText("Επαναλαμβανόμενες πληρωμές")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Νέο πάγιο" })).toBeInTheDocument();
  });

  it("stays in the band where there is no bar's place — the demo, or outside the layout", () => {
    render(
      <MemoryRouter>
        <PageHeader title="Πάγια" />
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { level: 1, name: "Πάγια" })).not.toHaveClass("visually-hidden");
  });
});

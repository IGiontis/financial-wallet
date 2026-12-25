import { beforeAll, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../i18n";
import { EmptyCardsLine } from "./EmptyCardsLine";
import type { EmptyCards } from "./useEmptyCards";

const empty = (more: Partial<EmptyCards> = {}): EmptyCards => ({ shut: () => true, some: true, opened: false, openAll: vi.fn(), ...more });

beforeAll(async () => void (await i18n.changeLanguage("en")));

describe("EmptyCardsLine", () => {
  it("says nothing while no card is shut", () => {
    const { container } = render(<EmptyCardsLine empty={empty({ some: false })} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("says why, and opens them when asked", async () => {
    const line = empty();
    render(<EmptyCardsLine empty={line} />);
    expect(screen.getByRole("status")).toHaveTextContent("no money to give");
    await userEvent.click(screen.getByRole("button"));
    expect(line.openAll).toHaveBeenCalledOnce();
  });

  it("offers nothing to press once opened, or where the day changes nothing", () => {
    const { rerender } = render(<EmptyCardsLine empty={empty({ opened: true })} />);
    expect(screen.queryByRole("button")).toBeNull();
    rerender(<EmptyCardsLine empty={empty()} fixed />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent("no money to give");
  });
});

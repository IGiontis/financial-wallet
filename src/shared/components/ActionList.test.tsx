import { describe, it, expect, vi, beforeAll } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../i18n";
import { ActionList, ActionRow } from "./ActionList";
import { DeleteButton } from "./DeleteButton";

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

describe("a record's actions as rows", () => {
  it("names each row by its word, the line only describing it, and runs it", async () => {
    const onClick = vi.fn();
    render(
      <ActionList>
        <ActionRow icon="i" label="History" line="Every deposit" onClick={onClick} />
        <DeleteButton row opensConfirm onClick={() => {}} />
      </ActionList>,
    );
    const list = screen.getByRole("group", { name: "Actions" });
    expect([...list.children].map((row) => row.textContent)).toEqual(["iHistoryEvery deposit", "Delete"]);
    const row = screen.getByRole("button", { name: "History" });
    expect(row).toHaveAccessibleDescription("Every deposit");
    await userEvent.click(row);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it("locked, says why in place of what it does", async () => {
    const onClick = vi.fn();
    render(<ActionRow icon="i" label="Forgive" line="It closes" reason="You're offline" disabled onClick={onClick} />);
    const row = screen.getByRole("button", { name: "Forgive" });
    expect(row).toBeDisabled();
    expect(row).toHaveAccessibleDescription("You're offline");
    await userEvent.click(row);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("while it runs is locked and says so", () => {
    render(<ActionRow icon="i" label="Take back" busy busyLabel="Saving…" onClick={() => {}} />);
    const row = screen.getByRole("button", { name: "Saving…" });
    expect(row).toBeDisabled();
    expect(row).toHaveAttribute("aria-busy", "true");
  });

  it("opens a field under itself only when it is expanded", () => {
    const { rerender } = render(<ActionRow icon="i" label="Another day" expanded={false} onClick={() => {}}>the field</ActionRow>);
    expect(screen.getByRole("button", { name: "Another day" })).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("the field")).toBeNull();
    rerender(<ActionRow icon="i" label="Another day" expanded onClick={() => {}}>the field</ActionRow>);
    expect(screen.getByText("the field")).toBeInTheDocument();
  });
});

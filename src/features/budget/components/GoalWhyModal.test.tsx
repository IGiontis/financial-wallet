import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEventBase from "@testing-library/user-event";
import { toast } from "react-toastify";
import i18n from "../../../i18n";
import { GoalWhyModal } from "./GoalWhyModal";
import { expectNoErrors } from "../../../test/noEarlyErrors";
import type { InvestmentGoalWithStats } from "../../../shared/types/IndexTypes";

// The question alone, for a goal that has no answer to it.

vi.mock("react-toastify", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("../../categories/useCategoryPresets", () => ({ useCategoryPresets: () => ({ presets: {}, change: vi.fn() }) }));
vi.mock("../../transactions/hooks/useTransactions", () => ({
  useCategories: () => ({ data: [{ id: "travel", name: "Travel", type: "expense", icon: "✈️" }, { id: "rent", name: "Rent", type: "expense", icon: "🏠" }] }),
  useCreateCategoryScope: () => ({ mutateAsync: vi.fn() }),
}));

const userEvent = userEventBase.setup({ delay: null });
const goal = { id: "g1", name: "Sifnos", icon: "🏖️" } as unknown as InvestmentGoalWithStats;
const open = () => {
  const said = { onClose: vi.fn(), onSubmit: vi.fn().mockResolvedValue(undefined) };
  render(<GoalWhyModal goal={goal} {...said} />);
  return said;
};
const press = (name: string) => userEvent.click(screen.getByRole("button", { name }));

beforeAll(async () => {
  await i18n.changeLanguage("en");
});
beforeEach(() => vi.clearAllMocks());

describe("what is it for, asked of an older goal", () => {
  it("names the goal, chooses nothing for him, and Save without an answer says what is missing", async () => {
    const { onSubmit, onClose } = open();
    expect(screen.getByRole("dialog")).toHaveTextContent("What is it for?");
    expect(screen.getByText("Sifnos")).toBeInTheDocument();
    expect(screen.queryByRole("option", { selected: true })).toBeNull();
    expectNoErrors(screen.getByRole("dialog"));

    await press("Save");
    expect(screen.getByText("Choose what the goal is for.")).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("option", { name: /Travel/ }));
    expect(screen.queryByText("Choose what the goal is for.")).toBeNull();
  });

  it.each([
    [/Rent/, "rent"],
    [/Just put aside/, "aside"],
  ])("%s: only that is written, it is said, and the dialog closes", async (choice, categoryId) => {
    const { onSubmit, onClose } = open();
    await userEvent.click(screen.getByRole("option", { name: choice }));
    expect(onSubmit).not.toHaveBeenCalled();
    await press("Save");
    // Nothing else of the goal is sent with it: its figures stay as stored.
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith("g1", { categoryId });
    expect(toast.success).toHaveBeenCalledWith(expect.stringContaining("Sifnos"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("Cancel writes nothing", async () => {
    const { onSubmit, onClose } = open();
    await userEvent.click(screen.getByRole("option", { name: /Travel/ }));
    await press("Cancel");
    expect(onSubmit).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

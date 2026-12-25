import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEventBase from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import i18n from "../../i18n";
import { checkChanges } from "../../test/formCheck";
import AddNewGoalModal from "./AddNewGoalModal";
import EditGoalModal from "./EditGoalModal";
import { investmentKeys } from "./useInvestments";
import { transactionKeys } from "../transactions/hooks/useTransactions";
import { expectNoErrors } from "../../test/noEarlyErrors";
import type { Category, InvestmentGoalWithStats } from "../../shared/types/IndexTypes";

// «What is it for?», the goal wizard's first question (R84) — over the real category lists, only the server stands in.

const api = vi.hoisted(() => ({ id: 0, createCategories: vi.fn(async () => ({})) }));
vi.mock("../../firebase/firestore", () => ({ createCategories: api.createCategories, newDocId: () => `new-${++api.id}` }));
vi.mock("../../shared/hooks/useAuth", () => ({ useAuth: () => ({ currentUser: { uid: "u1" } }) }));
vi.mock("../../shared/hooks/useCurrencyConverter", () => ({ useCurrencyConverter: () => ({ format: (n: number) => `€${n.toFixed(2)}`, baseCurrency: "EUR" }) }));
vi.mock("react-toastify", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const userEvent = userEventBase.setup({ delay: null });
const cat = (id: string, name: string, icon: string, type: "expense" | "income" = "expense") => ({ id, name, icon, type, userId: null, isDefault: true }) as unknown as Category;
const CATS = [cat("fuel", "Fuel", "⛽"), cat("games", "Games", "🎮"), cat("gifts-i", "Gifts", "🎁", "income"), cat("rent", "Rent", "🏠"), cat("travel", "Travel", "✈️")];
const REQUIRED = "Choose what the goal is for.";
const GOES_THERE = "When you spend from the goal, the expense goes to «Travel» by itself.";

let client: QueryClient;
const show = (form: React.ReactElement) => render(<QueryClientProvider client={client}>{form}</QueryClientProvider>);
const press = (name: string | RegExp) => userEvent.click(screen.getByRole("button", { name }));
const next = () => press(/^Next/);
const step = () => document.querySelector("[aria-current=step]")?.textContent;
/** Waits for the step to be this one: the form checks its answers before it moves. */
const onStep = (name: RegExp) => waitFor(() => expect(step()).toMatch(name));
/** Next, once for each step named. */
const nextTo = async (...names: RegExp[]) => {
  for (const name of names) {
    await next();
    await onStep(name);
  }
};
/** By the rail: only an edit has every step open. */
const toReview = async () => {
  await press(/Review$/);
  await onStep(/Review/);
};
const option = (name: string | RegExp) => screen.getByRole("option", { name });
const words = (root: HTMLElement) => within(root).getAllByRole("option").map((o) => o.textContent);

beforeAll(async () => {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});
beforeEach(() => {
  api.createCategories.mockClear();
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(transactionKeys.categories("u1"), CATS);
  client.setQueryData(investmentKeys.goals("u1"), [{ id: "g1", name: "Old car", categoryId: "fuel" }]);
});

const categoryName = () => screen.queryByPlaceholderText("e.g. Car instalments");
/** «Create» in the dialog the question's own «New» square opens, with this name written. */
async function makeCategory(name = "") {
  await press("New category");
  if (name) await userEvent.type(categoryName()!, name);
  await userEvent.click(within(categoryName()!.closest<HTMLElement>("[role=dialog]")!).getByRole("button", { name: "Create" }));
  // The wizard checks its step on a later tick: what it would do is done by now.
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
}

describe("a new goal is asked first what it is for", () => {
  const open = () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    show(<AddNewGoalModal isOpen onClose={() => {}} onSubmit={onSubmit} defaultGoalType="targeted" />);
    return onSubmit;
  };
  /** From the name to the save, everything else the same each time. */
  const finish = async () => {
    await userEvent.type(screen.getByLabelText(/^Goal name/), "Sifnos");
    await nextTo(/Amount/);
    await userEvent.type(screen.getByLabelText(/^Target amount/), "700");
    await nextTo(/Look/, /Review/);
  };

  it("offers what his goals already use, then the usual ones, then the rest — nothing chosen, no income", () => {
    open();
    expect(screen.getByText("What is it for?")).toBeInTheDocument();
    expect(words(screen.getByRole("group", { name: "Usual ones for goals" }))).toEqual(["⛽Fuel", "✈️Travel", "🎮Games", "🛟Just put aside"]);
    expect(words(screen.getByRole("group", { name: "All · A–Z" }))).toEqual(["🏠Rent"]);
    expect(screen.queryByRole("option", { selected: true })).toBeNull();
    expectNoErrors(screen.getByRole("dialog"));
  });

  it("Next with no answer stays and says so; an answer clears it, and a tap alone does not move on", async () => {
    open();
    await next();
    expect(await screen.findByText(REQUIRED)).toBeInTheDocument();
    expect(step()).toMatch(/What for/);
    await userEvent.click(option(/Travel/));
    await waitFor(() => expect(screen.queryByText(REQUIRED)).toBeNull());
    expect(step()).toMatch(/What for/);
    expect(option(/Travel/)).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText(GOES_THERE)).toBeInTheDocument();
    await nextTo(/Name/);
  });

  it("the review says it, its row goes back to it, and the last answer is the one saved", async () => {
    const onSubmit = open();
    await userEvent.click(option(/Travel/));
    await nextTo(/Name/);
    await finish();
    await press(/^✈️ Travel\s*What for/);
    await onStep(/What for/);
    await userEvent.click(option(/Games/));
    await nextTo(/Name/, /Amount/, /Look/, /Review/);
    expect(screen.getByRole("button", { name: /^🎮 Games\s*What for/ })).toBeInTheDocument();
    await press(/Confirm/);
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ name: "Sifnos", categoryId: "games", targetAmount: 700 });
  });

  it("«just put aside» is an answer, and is saved as one", async () => {
    const onSubmit = open();
    await userEvent.click(option(/Just put aside/));
    expect(screen.getByText("Money you save without knowing yet what for.")).toBeInTheDocument();
    await nextTo(/Name/);
    await finish();
    expect(screen.getByRole("button", { name: /^🛟 Just put aside\s*What for/ })).toBeInTheDocument();
    await press(/Confirm/);
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ categoryId: "aside", targetAmount: 700 });
  });

  it("closed half-way, the next one starts at the question with nothing chosen", async () => {
    open();
    await userEvent.click(option(/Travel/));
    await nextTo(/Name/);
    await userEvent.click(document.querySelector<HTMLButtonElement>(".modal .btn-close")!);
    expect(step()).toMatch(/What for/);
    expect(screen.queryByRole("option", { selected: true })).toBeNull();
  });

  it("an investment is not asked, and saves none", async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    show(<AddNewGoalModal isOpen onClose={() => {}} onSubmit={onSubmit} defaultGoalType="recurring" />);
    expect(step()).toMatch(/^1\s*Name/);
    expect(screen.queryByText("What for")).toBeNull();
    await userEvent.type(screen.getByLabelText(/^Investment name/), "ETF");
    await userEvent.click(screen.getByRole("radio", { name: /Tracking/ }));
    await nextTo(/Look/, /Review/);
    expect(screen.queryByRole("button", { name: /^What for/ })).toBeNull();
    await press(/Confirm/);
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0][0].categoryId).toBeUndefined();
  });
});

describe("a category made from the question", () => {
  const open = () => show(<AddNewGoalModal isOpen onClose={() => {}} onSubmit={vi.fn()} defaultGoalType="targeted" />);

  it("is made, and is the answer — still on the question, with nothing said to be missing", async () => {
    open();
    await makeCategory("Climbing");
    expect(await screen.findByRole("option", { name: /Climbing/ })).toHaveAttribute("aria-selected", "true");
    expect(api.createCategories).toHaveBeenCalledTimes(1);
    expect(step()).toMatch(/What for/);
    expect(screen.queryByText(REQUIRED)).toBeNull();
    await nextTo(/Name/);
  });

  it("refused — no name written — the category's dialog stays, and the goal's own question is as it was", async () => {
    open();
    await makeCategory();
    expect(api.createCategories).not.toHaveBeenCalled();
    expect(categoryName()).toBeInTheDocument();
    expect(screen.queryByText(REQUIRED)).toBeNull();
  });
});

describe("editing what a goal is for", () => {
  const older = {
    id: "g9",
    userId: "u1",
    name: "Sifnos",
    icon: "🏖️",
    color: "#10B981",
    goalType: "targeted",
    targetAmount: 700,
    targetPeriod: "custom",
    deadline: new Date(Date.UTC(2027, 5, 1)),
    isActive: true,
    isCompleted: false,
    totalSaved: 0,
    createdAt: new Date(2026, 0, 1),
    updatedAt: new Date(2026, 0, 1),
  } as unknown as InvestmentGoalWithStats;
  const open = (over: Partial<InvestmentGoalWithStats> = {}) => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    show(<EditGoalModal goal={{ ...older, ...over }} isOpen onClose={() => {}} onSubmit={onSubmit} />);
    return onSubmit;
  };

  it("an older goal may stay unanswered: Next goes on, nothing to save — and another change saves without it", async () => {
    const onSubmit = open();
    expect(step()).toMatch(/What for/);
    await nextTo(/Name/);
    await toReview();
    expect(screen.getByText(/^Without a category/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Confirm/ })).toBeDisabled();

    await press(/^2\s*Name/);
    await onStep(/Name/);
    await userEvent.type(screen.getByLabelText(/^Goal name/), " 2027");
    await toReview();
    expect(checkChanges()).toEqual([[expect.any(String), "Sifnos", "Sifnos 2027"]]);
    await press(/Confirm/);
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0]).toEqual(["g9", expect.objectContaining({ name: "Sifnos 2027", targetAmount: 700 })]);
    expect(onSubmit.mock.calls[0][1].categoryId).toBeUndefined();
  });

  it("answered it opens on its answer; the same one again is no change, another is, and only that is", async () => {
    const onSubmit = open({ categoryId: "travel" });
    expect(option(/Travel/)).toHaveAttribute("aria-selected", "true");
    await userEvent.click(option(/Travel/));
    await toReview();
    expect(screen.getByRole("button", { name: /Confirm/ })).toBeDisabled();
    await press(/^✈️ Travel\s*What for/);
    await onStep(/What for/);
    await userEvent.click(option(/Just put aside/));
    await toReview();
    expect(checkChanges()).toEqual([["What for", "✈️ Travel", expect.stringMatching(/Just put aside/)]]);
    await press(/Confirm/);
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    const [, data] = onSubmit.mock.calls[0];
    expect(data).toMatchObject({ categoryId: "aside", name: "Sifnos", icon: "🏖️", targetAmount: 700 });
    // The day was not touched: not sent.
    expect(data.deadline).toBeUndefined();
  });

  it("its category deleted since: nothing chosen, said as left empty in the review, and no change of its own", async () => {
    open({ categoryId: "gone" });
    expect(screen.queryByRole("option", { selected: true })).toBeNull();
    await toReview();
    expect(screen.getByText(/^Without a category/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Confirm/ })).toBeDisabled();
  });

  it("an investment's edit does not ask", () => {
    open({ targetPeriod: "monthly", deadline: undefined });
    expect(step()).toMatch(/^1\s*Name/);
    expect(screen.queryByText("What is it for?")).toBeNull();
  });

  it("a category made here is the answer, and the question stays until Next", async () => {
    open();
    await makeCategory("Climbing");
    expect(step()).toMatch(/What for/);
    expect(option(/Climbing/)).toHaveAttribute("aria-selected", "true");
  });

  it("a category refused — no name written — leaves its dialog open over the same question", async () => {
    open();
    await makeCategory();
    expect(step()).toMatch(/What for/);
    expect(categoryName()).toBeInTheDocument();
  });
});

import { describe, it, expect, vi, beforeAll } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../../i18n";
import IncomeFormModal from "./IncomeFormModal";
import { draftToIncome, emptyDraft, incomeToDraft, type IncomeDraft } from "../incomeForm";
import { makeFormats } from "../incomeText";
import type { Income } from "../incomesUtils";

// «Αν η μέρα πέσει Σαββατοκύριακο, πότε έρχεται;»: asked of a monthly or a yearly income, never of a weekly one.

vi.mock("../../../shared/hooks/useCachedList", () => ({ useCachedWorkspaceList: () => [] }));
vi.mock("../../../shared/hooks/useCurrencyConverter", () => ({
  useCurrencyConverter: () => ({ format: (n: number) => `€${n}`, convertToBase: (n: number) => n, baseCurrency: "EUR", displayCurrency: "EUR" }),
}));
vi.mock("../../categories/CategoryPicker", () => ({ default: () => <p>category picker</p>, CategoryPicker: () => <p>category picker</p> }));

const now = new Date(2026, 10, 12);
const salary: IncomeDraft = { ...emptyDraft(now, { categoryId: "c1", name: "Salary", amount: "1200", variable: false, day: "30", hasPause: false, isSalary: true, accountId: "a1" }) };
const QUESTION = "If the day falls on a weekend, when does it come?";
const group = () => screen.queryByRole("radiogroup", { name: QUESTION });
const chosen = () => within(group()!).getAllByRole("radio").find((r) => r.getAttribute("aria-checked") === "true")?.textContent;

function open(draft: IncomeDraft) {
  render(<IncomeFormModal draft={draft} isEdit={!!draft.id} startStep={2} categories={[]} accounts={[]} f={makeFormats("en")} now={now} onSave={() => {}} onClose={() => {}} />);
}

beforeAll(async () => {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});

describe("an income whose day falls on a weekend", () => {
  it("a new one starts on the Friday before, and the other answer can be picked", async () => {
    open(salary);
    expect(chosen()).toMatch(/Friday/);
    await userEvent.click(within(group()!).getAllByRole("radio")[1]);
    expect(chosen()).not.toMatch(/Friday/);
  });

  it("one saved before the question opens on its own day, as it has always been counted", () => {
    const old = { ...draftToIncome({ ...salary, id: "i1" }, (n) => n)! } as Income;
    delete old.fridayBefore;
    open(incomeToDraft(old, (n) => n, now));
    expect(chosen()).not.toMatch(/Friday/);
  });

  it("is not asked of a weekly one", () => {
    open({ ...salary, frequency: "weekly", day: "5", start: "2026-11-13" });
    expect(group()).toBeNull();
  });

  it("is kept with the income, and never with a weekly one", () => {
    expect(draftToIncome({ ...salary, fridayBefore: true }, (n) => n)?.fridayBefore).toBe(true);
    expect(draftToIncome({ ...salary, fridayBefore: false }, (n) => n)?.fridayBefore).toBeFalsy();
    expect(draftToIncome({ ...salary, frequency: "weekly", day: "5", start: "2026-11-13", fridayBefore: true }, (n) => n)?.fridayBefore).toBeFalsy();
  });
});

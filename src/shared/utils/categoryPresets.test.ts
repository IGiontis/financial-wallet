import { describe, expect, it } from "vitest";
import type { Category } from "../types/IndexTypes";
import { suggestIncomeCategory, kindForCategory } from "../../features/incomes/incomesUtils";
import { goalSpendCategoryId, usualGoalCategoryIds } from "../../features/budget/goalCategory";
import { categoryChoices } from "../../features/transactions/transactionFilter";
import { applyPresets, canHide, cleanPresets, offeredCategories, seededName, withPreset } from "./categoryPresets";

// The ready categories as one user changed them: laid over the shared list, never written on it.

const cat = (id: string, name: string, type: "income" | "expense" = "expense", isDefault = true) => ({ id, name, type, icon: "🎲", isDefault, userId: isDefault ? null : "u" }) as Category;
const LIST = [cat("fuel", "Fuel"), cat("other", "Other Expense"), cat("travel", "Travel"), cat("pay", "Salary", "income"), cat("otherIn", "Other Income", "income"), cat("mine", "Mine", "expense", false)];
const seen = (presets: Parameters<typeof applyPresets>[1]) => applyPresets(LIST, presets);
const one = (list: Category[], id: string) => list.find((c) => c.id === id)!;

describe("what is stored", () => {
  it("anything that is no preset is left out", () => {
    for (const bad of [undefined, null, "x", 3, []]) expect(cleanPresets(bad)).toEqual({});
    expect(cleanPresets({ a: { name: "  ", icon: "" }, b: null, c: { hidden: "yes" }, d: { name: "Gas", more: 1 }, e: { hidden: true } })).toEqual({ d: { name: "Gas" }, e: { hidden: true } });
  });

  it("a change keeps the rest; undone, nothing is left behind", () => {
    const renamed = withPreset({ a: { hidden: true } }, ["a", "b"], { name: "Gas" });
    expect(renamed).toEqual({ a: { hidden: true, name: "Gas" }, b: { name: "Gas" } });
    expect(withPreset(renamed, ["a", "b"], { name: undefined })).toEqual({ a: { hidden: true } });
    // Firestore refuses an undefined field.
    expect(JSON.stringify(Object.values(withPreset({}, ["a"], { name: "Gas", icon: undefined })).map(Object.keys))).toBe('[["name"]]');
  });
});

describe("the list as the user sees it", () => {
  it("only the ready ones change, the list held does not", () => {
    const before = structuredClone(LIST);
    const list = seen({ fuel: { name: "Gas" }, travel: { icon: "🏝️" }, mine: { name: "Taken" } });
    expect(one(list, "fuel")).toMatchObject({ name: "Gas", icon: "🎲", seed: { name: "Fuel", icon: "🎲" } });
    expect(one(list, "travel")).toMatchObject({ name: "Travel", icon: "🏝️" });
    expect(one(list, "mine")).toEqual(one(LIST, "mine"));
    expect(LIST).toEqual(before);
  });

  it("a renamed one is still known for what it is", () => {
    const list = seen({ fuel: { name: "Gas" }, other: { name: "Misc" }, pay: { name: "Job" }, travel: { name: "Trips" } });
    expect(seededName(one(list, "fuel"))).toBe("Fuel");
    expect(goalSpendCategoryId(undefined, list)).toBe("other");
    expect(suggestIncomeCategory("salary", list)?.id).toBe("pay");
    expect(kindForCategory(one(list, "pay"))).toBe("salary");
    expect(usualGoalCategoryIds([], list)).toContain("travel");
  });

  it("a hidden one is offered nowhere, unless the form already has it", () => {
    const list = seen({ travel: { hidden: true }, pay: { hidden: true } });
    expect(offeredCategories(list).map((c) => c.id)).toEqual(["fuel", "other", "otherIn", "mine"]);
    expect(offeredCategories(list, ["travel"]).map((c) => c.id)).toContain("travel");
    expect(suggestIncomeCategory("salary", list)?.id).toBe("otherIn");
    expect(usualGoalCategoryIds([], list)).not.toContain("travel");
  });

  it("the filter of records names a hidden one only while a record is in it", () => {
    const list = seen({ travel: { hidden: true } });
    const names = (ids: string[]) => categoryChoices(list, ids.map((categoryId) => ({ categoryId })), { label: (n) => n }).map((c) => c.name);
    expect(names([])).not.toContain("Travel");
    expect(names(["travel"])).toContain("Travel");
  });

  it("the two that take what fits nowhere cannot be hidden, whatever they are called; the user's own neither", () => {
    const list = seen({ other: { name: "Misc" } });
    expect(list.filter(canHide).map((c) => c.id)).toEqual(["fuel", "travel", "pay"]);
  });
});

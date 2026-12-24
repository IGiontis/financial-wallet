import { describe, it, expect } from "vitest";
import { goalCategory, goalSpendCategoryId, PUT_ASIDE, usualGoalCategoryIds } from "./goalCategory";

// What a goal is for (R84): which category it names, which are offered first, and where its spending goes.

const cat = (id: string, name: string, type: "expense" | "income" = "expense") => ({ id, name, type });
const CATS = [
  cat("education", "Education"),
  cat("fuel", "Fuel"),
  cat("games", "Games"),
  cat("shopping", "Shopping"),
  cat("travel", "Travel"),
  cat("clothes", "Ρούχα"),
  cat("home", "Σπίτι"),
  cat("other", "Other Expense"),
  cat("gifts-i", "Gifts", "income"),
];
const goalsFor = (...ids: (string | undefined)[]) => ids.map((categoryId) => ({ categoryId }));

describe("the category a goal is for", () => {
  it("is the one it names; none when never asked, put aside, or its category is gone", () => {
    expect(goalCategory({ categoryId: "travel" }, CATS)?.name).toBe("Travel");
    for (const categoryId of [undefined, PUT_ASIDE, "deleted"]) expect(goalCategory({ categoryId }, CATS)).toBeUndefined();
    expect(goalCategory(undefined, CATS)).toBeUndefined();
  });
});

describe("where money spent from a goal is filed", () => {
  it("in the goal's own category", () => {
    expect(goalSpendCategoryId({ categoryId: "travel" }, CATS)).toBe("travel");
  });

  it("else in «Other Expense»: never asked, put aside, its category deleted, or no goal", () => {
    for (const goal of [{}, { categoryId: PUT_ASIDE }, { categoryId: "deleted" }, undefined]) expect(goalSpendCategoryId(goal, CATS)).toBe("other");
  });

  it("nowhere yet while the categories have not come", () => {
    expect(goalSpendCategoryId({ categoryId: "travel" }, [])).toBe("");
  });
});

describe("the ones offered first", () => {
  it("with no goal answered: the usual ones in their own order, five at most, only those there", () => {
    // Travel, clothes, games, home; no expense «Gifts» here; then Shopping makes five and Education is left out.
    expect(usualGoalCategoryIds([], CATS)).toEqual(["travel", "clothes", "games", "home", "shopping"]);
    expect(usualGoalCategoryIds([], [cat("fuel", "Fuel"), cat("games", "Games")])).toEqual(["games"]);
    expect(usualGoalCategoryIds([], [])).toEqual([]);
  });

  it("the ones their goals use go ahead, most used first, none twice and still five", () => {
    expect(usualGoalCategoryIds(goalsFor("games", "fuel", "fuel", "games", "fuel", "home"), CATS)).toEqual(["fuel", "games", "home", "travel", "clothes"]);
    // More than five in use: the five most used.
    const many = usualGoalCategoryIds(goalsFor("education", "education", "fuel", "games", "shopping", "travel", "clothes", "clothes"), CATS);
    expect(many).toHaveLength(5);
    expect(many.slice(0, 2).sort()).toEqual(["clothes", "education"]);
  });

  it("a deleted category, «just put aside» and no answer count for nothing", () => {
    expect(usualGoalCategoryIds(goalsFor("deleted", "deleted", PUT_ASIDE, PUT_ASIDE, undefined), CATS)).toEqual(usualGoalCategoryIds([], CATS));
  });

  it("the income half of a category is never offered, used or not", () => {
    const both = [cat("gifts-i", "Gifts", "income"), cat("gifts-x", "Gifts"), cat("travel-i", "Travel", "income")];
    expect(usualGoalCategoryIds([], both)).toEqual(["gifts-x"]);
    expect(usualGoalCategoryIds(goalsFor("travel-i"), both)).toEqual(["gifts-x"]);
  });

  it("one he made himself is found however he wrote it", () => {
    expect(usualGoalCategoryIds([], [cat("t", "ταξιδια"), cat("g", " ΔΏΡΑ ")])).toEqual(["t", "g"]);
  });
});

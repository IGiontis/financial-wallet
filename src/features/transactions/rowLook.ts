import type { Transaction, Category } from "../../shared/types/IndexTypes";
import { toneChip } from "../../shared/utils/tone";
import { seededName } from "../../shared/utils/categoryPresets";
import { isGoalWithdrawal, isMoneyMove } from "../../shared/utils/moneyModel";
import { findCategory } from "../../shared/utils/categories";

// Tinted chips, from the semantic tokens so the fill and the text both follow the theme.

export const tinted = (token: string, strength = 16): React.CSSProperties => ({
  background: `color-mix(in srgb, var(${token}) ${strength}%, transparent)`,
  color: `var(${token})`,
});

export function getInvestmentBadgeStyle(contributionType: string | undefined): React.CSSProperties {
  return { fontSize: "var(--fs-caption)", border: "none", ...(contributionType === "withdrawal" ? toneChip("invest") : tinted("--bs-primary")) };
}

/** Money back out of a goal is the one to notice, so it is the stronger of the two. */
export function getGoalBadgeStyle(contributionType: string | undefined): React.CSSProperties {
  return { fontSize: "var(--fs-caption)", border: "none", ...toneChip("goal", contributionType === "withdrawal") };
}

/** A row's amount, as a chip: the wash and the lettering are the theme's (`--figure-chip-*`). */
export function getAmountChipStyle(tx: Transaction): React.CSSProperties {
  // The tone's 1px edge is an inset shadow (as `toneChip`'s), so the chip keeps its size; the lettering stays the figure's exact shade.
  const chip = (accent: string, text: string, edge: string): React.CSSProperties => ({
    background: `color-mix(in srgb, var(${accent}) var(--figure-chip-wash), transparent)`,
    color: `var(${text})`,
    boxShadow: `inset 0 0 0 1px var(${edge})`,
  });
  // Neither side's colour: the money only changed account.
  if (tx.transferId) return { ...tinted("--color-text-secondary"), boxShadow: "inset 0 0 0 1px var(--border)" };
  if (tx.isGoalTransaction) return chip("--color-goal", "--figure-chip-goal", "--goal-edge");
  if (tx.isInvestmentTransaction) return chip("--color-invest", "--figure-chip-invest", "--invest-edge");
  return tx.type === "income" ? chip("--color-income", "--figure-chip-income", "--income-edge") : chip("--color-expense", "--figure-chip-expense", "--expense-edge");
}

export function resolveCategory(tx: Transaction, categories: Category[]): Category | undefined {
  if (tx.isGoalTransaction) {
    return { id: "__goal__", name: "Goal", icon: "🎯", type: "expense", isDefault: true, userId: null, createdAt: new Date(), updatedAt: new Date() } as Category;
  }
  if (tx.isInvestmentTransaction) return categories.find((c) => seededName(c) === "Investments");
  return findCategory(categories, tx.categoryId) as Category | undefined;
}

/** Money in: an income, or money taken back out of an investment. */
export const isMoneyIn = (tx: Transaction) => (tx.isGoalTransaction || tx.isInvestmentTransaction ? tx.contributionType === "withdrawal" : tx.type === "income");

/** Money that only changed place: a transfer between the reader's own accounts, a debt's, or a goal's set free. */
export const onlyMoved = (tx: Transaction) => isMoneyMove(tx) || isGoalWithdrawal(tx);

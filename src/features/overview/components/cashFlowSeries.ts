// Shared by the chart and its legend, free of recharts imports so the legend renders while the chart is still loading.

export const SERIES = [
  { key: "income", token: "--color-income", labelKey: "overview.income" },
  { key: "expenses", token: "--color-expense", labelKey: "overview.expenses" },
  { key: "investments", token: "--color-invest", labelKey: "overview.invested" },
  { key: "goals", token: "--color-goal", labelKey: "overview.goals" },
] as const;

export const cssVar = (name: string) => `var(${name})`;

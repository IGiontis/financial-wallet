import type { TFunction } from "i18next";
import type { BillPayment, Category, InvestmentGoal, TransactionType } from "../../../shared/types/IndexTypes";
import { categoryLabel, findCategory } from "../../../shared/utils/categories";
import { firestoreToDate } from "../../../shared/utils/dates";
import { ACCOUNTS_KEY, CHECK_INS_KEY, checkInDate, storedCardName, type BalanceCheckIn, type MoneyAccount } from "../../accounts/accountsUtils";
import { getFrequencyLabel } from "../../bills/billsUtils";
import { periodLabel, spanOfKey } from "../../bills/billPeriodText";
import { isSavingsGoal } from "../../budget/goalKinds";
import { computeGoalStats } from "../../budget/investmentsUtils";
import { readBusinesses } from "../../business/businessEdit";
import { BUSINESSES_KEY } from "../../business/businessKeys";
import { computeDebtStatus } from "../../debts/debtsUtils";
import { makeFormats, scheduleText } from "../../incomes/incomeText";
import { INCOMES_KEY, type Income } from "../../incomes/incomesUtils";
import { LINES_KEY } from "../../plannerPage/limits";
import { PLANNER_KEYS } from "../../plannerPage/plannerInputs";
import type { BudgetLine, OneOff } from "../../plannerPage/plannerUtils";
import type { AccountData } from "./accountData";
import { transactionsSheet } from "./transactionsSheet";
import type { Cell, Sheet } from "./xlsx";

export interface SheetWords {
  /** The categories as the app shows them: the ready ones too, with what the user changed on them. */
  categories: Category[];
  /** What the amounts are stored in: they are written as stored, never converted. */
  currency: string;
  t: TFunction;
  lang: string;
  now?: Date;
}

const day = (date: Date | undefined): Cell => (date ? firestoreToDate(date) : undefined);
const newestFirst = <T>(rows: readonly T[], dateOf: (row: T) => Date) => [...rows].sort((a, b) => firestoreToDate(dateOf(b)).getTime() - firestoreToDate(dateOf(a)).getTime());

/**
 * The account as a workbook, a sheet for each thing the app keeps, in the app's own words: the names of cards, categories, goals
 * and people, never an id. Its totals are the app's (`computeGoalStats`, `computeDebtStatus`). One with nothing in it is left out.
 */
export function accountSheets(data: AccountData, { categories, currency, t, lang, now = new Date() }: SheetWords): Sheet[] {
  const { profile } = data;
  const kept = <T>(key: string): T[] => {
    const value = profile?.workspace?.[key];
    return Array.isArray(value) ? (value as T[]) : [];
  };
  const accounts = kept<MoneyAccount>(ACCOUNTS_KEY);
  const card = (id: string | undefined) => storedCardName(id, accounts, t);
  const category = (id: string | undefined) => categoryLabel(findCategory(categories, id)?.name, t);
  const named = <T extends { id: string }>(rows: T[], name: (row: T) => string) => {
    const names = new Map(rows.map((row) => [row.id, name(row)]));
    return (id: string) => names.get(id) ?? t("settings.download.deleted");
  };
  const kind = (type: TransactionType) => t(type === "income" ? "transactions.income" : type === "investment" ? "nav.investments" : "transactions.expense");

  const date = { title: t("common.date"), width: 13 };
  const name = { title: t("common.name"), width: 28 };
  const notes = { title: t("common.notes"), width: 40 };
  const cardColumn = { title: t("transactions.wizard.account"), width: 22 };
  const type = { title: t("transactions.wizard.type"), width: 18 };
  const state = { title: t("settings.download.state"), width: 14 };
  const howOften = { title: t("incomes.card.howOften"), width: 28 };
  const money = (title: string) => ({ title: `${title} (${currency})`, width: 17, money: true });
  const amount = money(t("common.amount"));

  const bill = new Map(data.bills.map((b) => [b.id, b]));
  const billName = named(data.bills, (b) => b.name);
  const goalName = named(data.investmentGoals, (g) => g.name);
  const person = named(data.debts, (d) => d.person);
  const businesses = readBusinesses(profile?.workspace?.[BUSINESSES_KEY]);
  const f = makeFormats(lang);

  const periodOf = (p: BillPayment) => {
    const of = bill.get(p.billId);
    return of ? periodLabel(of.frequency, spanOfKey(of, p.periodKey), t, lang) : p.periodKey;
  };
  const goalState = (g: InvestmentGoal) => t(g.isCompleted ? "common.completed" : g.isActive ? "goals.statusActive" : "common.paused");
  const moves = (g: InvestmentGoal) => data.investmentContributions.filter((c) => c.goalId === g.id);

  const sheets: Sheet[] = [
    { name: t("nav.transactions"), ...transactionsSheet(data.transactions, { categories, accounts, currency, t }) },
    {
      name: t("nav.bills"),
      columns: [name, { title: t("common.category"), width: 22 }, amount, howOften, state, notes],
      rows: data.bills.map((b) => {
        const often = getFrequencyLabel(b);
        return [b.name, category(b.categoryId), b.amount, t(often.key, { count: often.count }), t(b.isActive ? "goals.statusActive" : "common.paused"), b.notes];
      }),
    },
    {
      name: t("settings.download.billPayments"),
      columns: [date, name, { title: t("settings.download.period"), width: 22 }, amount, notes],
      // A month another payment closed has no money of its own: that payment has it.
      rows: newestFirst(data.billPayments, (p) => p.paidDate).map((p) => [day(p.paidDate), billName(p.billId), periodOf(p), p.coveredBy ? undefined : p.amount, p.coveredBy && t("bills.clear.covered")]),
    },
    {
      name: t("settings.download.goals"),
      columns: [name, type, money(t("goals.targetLabel")), money(t("settings.download.saved")), { title: t("goals.deadline"), width: 13 }, state, notes],
      rows: data.investmentGoals.map((g) => [
        g.name,
        t(isSavingsGoal(g) ? "categories.goal" : "nav.investments"),
        g.targetAmount,
        computeGoalStats(g, moves(g)).totalSaved,
        day(g.deadline),
        goalState(g),
        g.notes,
      ]),
    },
    {
      name: t("settings.download.goalMoves"),
      columns: [date, name, type, amount, cardColumn, notes],
      rows: newestFirst(data.investmentContributions, (c) => c.date).map((c) => [day(c.date), goalName(c.goalId), t(c.contributionType === "deposit" ? "transactions.deposit" : "transactions.withdrawal"), c.amount, card(c.accountId), c.notes]),
    },
    {
      name: t("nav.debts"),
      columns: [
        { title: t("debts.addWizard.stepWho"), width: 22 },
        type,
        { title: t("settings.download.what"), width: 28 },
        amount,
        money(t("settings.download.paidBack")),
        money(t("overview.sumLeft")),
        date,
        { title: t("goals.deadline"), width: 13 },
        { title: `${t("debts.statRate")} %`, width: 12 },
        notes,
      ],
      rows: newestFirst(data.debts, (d) => d.date).map((d) => {
        const { paid, remaining } = computeDebtStatus(d, data.debtPayments, now);
        return [d.person, t(d.direction === "owed_by_me" ? "debts.sideOwe" : "debts.sideOwed"), d.label, d.amount, paid, remaining, day(d.date), day(d.dueDate), d.interestRate, d.notes];
      }),
    },
    {
      name: t("settings.download.debtPayments"),
      columns: [date, { title: t("debts.addWizard.stepWho"), width: 22 }, amount, cardColumn, notes],
      rows: newestFirst(data.debtPayments, (p) => p.date).map((p) => [day(p.date), person(p.debtId), p.amount, card(p.accountId), p.notes]),
    },
    {
      name: t("nav.accounts"),
      columns: [date, cardColumn, type, money(t("settings.download.balance"))],
      rows: cardRows(accounts, kept<BalanceCheckIn>(CHECK_INS_KEY), t),
    },
    {
      name: t("nav.incomes"),
      columns: [name, amount, howOften, cardColumn, state],
      rows: kept<Income>(INCOMES_KEY).map((i) => [i.name, i.amount, scheduleText(i, t, f), card(i.accountId), t(i.active === false ? "settings.download.archived" : "goals.statusActive")]),
    },
    {
      name: t("nav.planner"),
      columns: [name, type, amount, howOften, { title: t("overview.from"), width: 13 }, { title: t("settings.download.until"), width: 13 }, { title: t("transactions.categories"), width: 40 }],
      rows: [
        ...kept<BudgetLine>(LINES_KEY).map((l): Cell[] => [l.label || t("settings.download.limit"), kind(l.kind), l.amount, t("bills.monthly"), l.from, l.until ?? l.to, l.categoryIds?.map(category).join(", ")]),
        ...kept<OneOff>(PLANNER_KEYS.oneOffs).map((o): Cell[] => {
          const often = getFrequencyLabel({ frequency: "monthly", intervalCount: o.every });
          return [o.label, kind("income"), o.amount, o.every ? t(often.key, { count: often.count }) : t("settings.download.once"), o.date, o.until, undefined];
        }),
      ],
    },
    {
      name: t("nav.business"),
      columns: [date, { title: t("nav.business"), width: 22 }, { title: t("settings.download.what"), width: 28 }, type, amount, cardColumn, notes],
      // A row for each line of a day's closing; money out with a minus, so a day adds up to its profit.
      rows: newestFirst(data.businessEntries, (e) => e.date).flatMap((e) => {
        const of = businesses.find((b) => b.id === e.businessId);
        const line = named([...(of?.incomeLines ?? []), ...(of?.expenseLines ?? [])], (l) => l.name);
        const row = (what: string | undefined, side: "income" | "expense", sum: number, note?: string): Cell[] => [day(e.date), of?.name ?? t("settings.download.deleted"), what, kind(side), sum, card(e.accountId), [note, e.notes].filter(Boolean).join(" · ")];
        return [...e.incomes.map((l) => row(line(l.lineId), "income", l.amount)), ...e.expenses.map((l) => row(l.lineId ? line(l.lineId) : l.name, "expense", -l.amount, l.note))];
      }),
    },
    {
      name: t("transactions.categories"),
      columns: [name, type],
      rows: data.categories.filter((c) => c.userId).map((c) => [categoryLabel(c.name, t), kind(c.type)]),
    },
    { name: t("transactions.payees"), columns: [name], rows: (profile?.savedPayees ?? []).map((payee) => [payee]) },
    {
      name: t("settings.download.profile"),
      columns: [
        { title: t("settings.download.what"), width: 22 },
        { title: t("settings.download.value"), width: 40 },
      ],
      rows: profile
        ? (
            [
              [t("common.name"), profile.displayName || [profile.firstName, profile.lastName].filter(Boolean).join(" ")],
              [t("auth.email"), profile.email],
              [t("settings.currency"), profile.currency],
              [t("settings.download.since"), day(profile.createdAt)],
            ] as Cell[][]
          ).filter((row) => row[1])
        : [],
    },
  ];
  return sheets.filter((sheet, i) => i === 0 || sheet.rows.length > 0);
}

/** Every balance read off a card, newest first; a card never read stands there with none. */
function cardRows(accounts: MoneyAccount[], checkIns: BalanceCheckIn[], t: TFunction): Cell[][] {
  const kindOf = (id: string) => {
    const account = accounts.find((a) => a.id === id);
    return account && t(account.kind === "cash" ? "accounts.kindCash" : "accounts.kindBank");
  };
  const read = new Set(checkIns.flatMap((c) => Object.keys(c.amounts)));
  return [
    ...newestFirst(checkIns, checkInDate).flatMap((c) => Object.entries(c.amounts).map(([id, sum]): Cell[] => [checkInDate(c), storedCardName(id, accounts, t), kindOf(id), sum])),
    ...accounts.filter((a) => !read.has(a.id)).map((a): Cell[] => [undefined, a.name, kindOf(a.id), undefined]),
  ];
}

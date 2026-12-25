import { useTranslation } from "react-i18next";
import { FormCheck, type CheckRow } from "../../../shared/components/FormCheck";
import { useCurrencyConverter } from "../../../shared/hooks/useCurrencyConverter";
import type { Category } from "../../../shared/types/IndexTypes";
import { categoryLabel } from "../../../shared/utils/categories";
import { changedAnswers, type Answer } from "../../../shared/utils/changedAnswers";
import { parseISODay, parseISOMonth } from "../../../shared/utils/dates";
import { sentenceCase } from "../../../shared/utils/upperCase";
import type { MoneyAccount } from "../../accounts/accountsUtils";
import { yearlyPauseMonths } from "../../bills/billsUtils";
import { scheduleText, type IncomeFormats } from "../incomeText";
import { incomeIcon, type Income } from "../incomesUtils";

type AskedOn = "what" | "amount" | "when" | "where";

interface IncomeCheckProps {
  /** An edit: what the form opened with, as it would be saved. */
  stored?: Income;
  income: Income;
  /** The category on screen: an old income keeps none of its own. */
  category?: Category;
  categories: readonly Category[];
  accounts: readonly MoneyAccount[];
  nextDates: readonly Date[];
  f: IncomeFormats;
  onGo: (step: AskedOn) => void;
}

/** An income's check, before it is saved. */
export function IncomeCheck({ stored, income, category, categories, accounts, nextDates, f, onGo }: IncomeCheckProps) {
  const { t } = useTranslation();
  const { format } = useCurrencyConverter();

  const named = (c: Category | undefined) => (c ? `${c.icon ?? ""} ${categoryLabel(c.name, t)}`.trim() : "");
  const account = (i: Income) => accounts.find((a) => a.id === i.accountId)?.name;
  const month = (value: string) => {
    const date = parseISOMonth(value);
    return date ? f.monthYearShort.format(date) : value;
  };
  const start = (i: Income) => {
    const day = i.frequency === "weekly" && parseISODay(i.start);
    return day ? f.dayMonth.format(day) : month(i.start);
  };
  const pause = ({ pause: p }: Income) => {
    if (!p) return t("common.no");
    if (p.yearly) return `${yearlyPauseMonths(p).map((m) => f.monthShort.format(new Date(2026, m, 1))).join(", ")} · ${t("incomes.form.reviewYearly")}`;
    return `${month(p.from)} – ${p.to ? month(p.to) : t("incomes.form.pauseForever")}`;
  };

  const answers: Answer<Income>[] = [
    { label: t("common.category"), of: (i) => [i.categoryId, i.kind], say: (i) => named(categories.find((c) => c.id === i.categoryId)) },
    { label: t("common.name"), of: (i) => i.name, say: (i) => i.name },
    { label: t("incomes.card.where"), of: (i) => i.accountId, say: (i) => account(i) ?? "" },
    { label: t("common.amount"), of: (i) => i.amount, say: (i) => format(i.amount) },
    { label: t("check.amountIs"), of: (i) => i.variable, say: (i) => t(i.variable ? "incomes.form.reviewVariable" : "incomes.form.reviewFixed") },
    { label: t("incomes.card.howOften"), of: (i) => [i.frequency, i.every ?? 1, i.day ?? null, i.month ?? null, !!i.fridayBefore], say: (i) => scheduleText(i, t, f) },
    { label: t("incomes.form.start"), of: (i) => i.start, say: start },
    { label: t("incomes.card.pause"), of: (i) => i.pause, say: pause },
    { label: t("incomes.form.reviewEnds"), of: (i) => i.end, say: (i) => (i.end ? month(i.end) : t("incomes.form.reviewNoEnd")) },
    { label: t("incomes.form.reviewSalary"), of: (i) => i.isSalary, say: (i) => t(i.isSalary ? "common.yes" : "common.no") },
  ];

  const schedule = scheduleText(income, t, f);
  const rows: CheckRow<AskedOn>[] = [
    {
      step: "when",
      title: sentenceCase(schedule),
      sub: [`${t("incomes.form.reviewFrom")} ${start(income)}`, nextDates.length > 0 && t("incomes.form.nextDates", { dates: nextDates.map((d) => f.dayMonth.format(d)).join(" · ") })].filter(Boolean).join("\n"),
    },
    { step: "amount", title: account(income) ?? t("incomes.card.noAccount"), sub: sentenceCase(t(income.variable ? "incomes.form.variable" : "incomes.card.fixed")) },
    { step: "what", title: named(category), sub: t("common.category") },
    ...(income.pause ? [{ step: "where" as const, title: t("incomes.card.pause"), sub: pause(income) }] : []),
    ...(income.end ? [{ step: "where" as const, title: t("incomes.form.reviewEnds"), sub: month(income.end) }] : []),
    ...(income.isSalary ? [{ step: "where" as const, title: t("incomes.form.isSalary") }] : []),
  ];

  return (
    <FormCheck
      icon={category?.icon ?? incomeIcon(income, categories)}
      title={income.name}
      figure={`${income.variable ? "≈ " : ""}${format(income.amount)}`}
      line={schedule}
      changes={changedAnswers(stored, income, answers)}
      rows={rows}
      onGo={onGo}
      without={[!income.pause && t("incomes.form.no.pause"), !income.end && t("incomes.form.no.end"), !income.isSalary && t("incomes.form.no.salary")].filter((x) => x !== false)}
    />
  );
}

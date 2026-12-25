import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { FormCheck, type CheckRow } from "../../shared/components/FormCheck";
import { useCurrencyConverter } from "../../shared/hooks/useCurrencyConverter";
import type { Category } from "../../shared/types/IndexTypes";
import { categoryLabel } from "../../shared/utils/categories";
import { changedAnswers, type Answer } from "../../shared/utils/changedAnswers";
import { dateFormat, formatDay, parseISOMonth } from "../../shared/utils/dates";
import { sentenceCase } from "../../shared/utils/upperCase";
import { billComparable, draftBill, instalmentsOf, pauseFromValues, type BILL_STEPS, type BillFormValues } from "./billForm";
import { computeBillStatus, yearlyPauseMonths } from "./billsUtils";

interface BillCheckProps {
  /** An edit: what the form opened with. */
  stored?: BillFormValues;
  values: BillFormValues;
  category: (id: string) => Category | undefined;
  /** A typed amount as it is stored. */
  toBase: (typed: number) => number;
  warning?: ReactNode;
  onGo: (step: (typeof BILL_STEPS)[number]) => void;
}

/** A bill's check, before it is saved. */
export function BillCheck({ stored, values, category, toBase, warning, onGo }: BillCheckProps) {
  const { t, i18n } = useTranslation();
  const { format } = useCurrencyConverter();
  const lang = i18n.resolvedLanguage;

  const amount = (v: BillFormValues) => (Number(v.amount) > 0 ? format(toBase(Number(v.amount))) : "");
  const categoryName = (v: BillFormValues) => {
    const found = category(v.categoryId);
    return found ? `${found.icon ?? ""} ${categoryLabel(found.name, t)}`.trim() : "";
  };
  const month = (value: string) => {
    const date = parseISOMonth(value);
    return date ? dateFormat("monthYearShort", lang).format(date) : "";
  };
  const monthShort = (m: number) => dateFormat("monthShort", lang).format(new Date(2026, m, 1));

  const every = (v: BillFormValues) => {
    const count = Math.max(1, Number(v.intervalCount) || 1);
    const unit = v.frequency === "weekly" ? "bills.intervalWeeks" : v.frequency === "yearly" ? "bills.intervalYears" : "bills.intervalMonths";
    return count === 1 ? t(`bills.check.every_${v.frequency}`) : t("bills.wizard.every", { count, unit: t(unit, { count }) });
  };
  const due = (v: BillFormValues) => {
    if (v.dueDay === "") return "";
    if (v.frequency === "weekly") return dateFormat("weekday", lang).format(new Date(2024, 0, 7 + Number(v.dueDay)));
    return v.frequency === "yearly" && v.dueMonth !== "" ? `${v.dueDay} ${monthShort(Number(v.dueMonth))}` : t("bills.wizard.dueDay", { day: v.dueDay });
  };
  const cadence = [every(values), due(values)].filter(Boolean).join(", ");
  const instalments = (v: BillFormValues) => {
    const { count, spacing } = instalmentsOf(v);
    return count > 1 ? t("bills.wizard.installments", { count, months: spacing }) : t("bills.wizard.oneGo");
  };
  const grace = (v: BillFormValues) => (v.hasGrace && v.graceDays !== "" ? t("bills.wizard.graceDays", { count: Number(v.graceDays) }) : t("common.no"));
  const pause = (v: BillFormValues) => {
    if (!v.hasPause) return t("common.no");
    if (v.pauseKind === "forever") return t("bills.wizard.pauseForever", { from: month(v.pauseFrom) });
    if (!v.pauseYearly) return `${month(v.pauseFrom)} – ${month(v.pauseTo)}`;
    const months = yearlyPauseMonths({ from: v.pauseFrom, to: v.pauseTo, months: v.pauseMonths ?? undefined });
    return `${months.map(monthShort).join(", ")} · ${t("bills.wizard.everyYear")}`;
  };

  const answers: Answer<BillFormValues>[] = [
    { label: t("common.name"), of: (v) => v.name, say: (v) => v.name.trim() },
    { label: t("bills.activeSwitch"), of: (v) => v.isActive, say: (v) => t(v.isActive ? "common.yes" : "common.no") },
    { label: t("common.amount"), of: (v) => v.amount, say: amount },
    { label: t("check.amountIs"), of: (v) => v.isVariableAmount, say: (v) => t(v.isVariableAmount ? "bills.wizard.variable" : "bills.wizard.fixed") },
    { label: t("common.category"), of: (v) => v.categoryId, say: categoryName },
    { label: t("bills.wizard.everyLabel"), of: (v) => [v.frequency, v.intervalCount], say: every },
    { label: t("bills.wizard.due"), of: (v) => (v.dueDay === "" ? null : [v.dueDay, v.frequency === "weekly", billComparable(v).dueMonth]), say: due },
    { label: t("bills.startingFrom"), of: (v) => v.anchorMonth, say: (v) => month(v.anchorMonth) },
    { label: t("bills.check.firstMonth"), of: (v) => v.startsOn, say: (v) => month(v.startsOn) },
    { label: t("bills.installments"), of: (v) => [instalmentsOf(v).count, instalmentsOf(v).spacing], say: instalments },
    { label: t("bills.hasGrace"), of: (v) => billComparable(v).graceDays, say: grace },
    { label: t("bills.hasPause"), of: (v) => billComparable(v).pause, say: pause },
    { label: t("common.notes"), of: (v) => v.notes, say: (v) => v.notes },
  ];

  const { count: parts } = instalmentsOf(values);
  // The date the list will ask for it first, by the list's own rule.
  const first = !stored && values.isActive && values.dueDay !== "" ? computeBillStatus({ ...draftBill(values, 0), startsOn: values.startsOn || undefined }, []).nextDueDate : undefined;
  const late = !!values.hasGrace && values.graceDays !== "";
  const paused = !!pauseFromValues(values);
  const notes = values.notes.trim();

  const rows: CheckRow<(typeof BILL_STEPS)[number]>[] = [
    ...(values.isActive ? [] : [{ step: "what" as const, title: t("bills.check.notActive"), sub: t("bills.check.notActiveSub") }]),
    {
      step: "when",
      title: sentenceCase(cadence),
      sub: [
        Number(values.intervalCount) > 1 && t("bills.check.countsFrom", { month: month(values.anchorMonth) }),
        values.startsOn && t("bills.check.startsIn", { month: month(values.startsOn) }),
        parts > 1 && sentenceCase(instalments(values)),
        first && t("bills.check.firstPayment", { day: formatDay(first, lang) }),
      ]
        .filter(Boolean)
        .join("\n"),
    },
    { step: "amount", title: t(values.isVariableAmount ? "bills.check.variable" : "bills.check.fixed"), sub: t("bills.check.category", { name: categoryName(values) }) },
    ...(late ? [{ step: "extras" as const, title: t("bills.hasGrace"), sub: grace(values) }] : []),
    ...(paused ? [{ step: "extras" as const, title: t("bills.hasPause"), sub: pause(values) }] : []),
    ...(notes ? [{ step: "extras" as const, title: t("common.notes"), sub: notes }] : []),
  ];

  return (
    <FormCheck
      icon={category(values.categoryId)?.icon ?? "🧾"}
      title={values.name.trim()}
      figure={`${values.isVariableAmount ? "≈ " : ""}${amount(values)}`}
      line={cadence}
      changes={changedAnswers(stored, values, answers)}
      warning={warning}
      rows={rows}
      onGo={onGo}
      without={[
        values.dueDay === "" && t("bills.check.no.day"),
        parts === 1 && t("bills.check.no.instalments"),
        !late && t("bills.check.no.late"),
        !paused && t("bills.check.no.pause"),
        !notes && t("check.no.notes"),
      ].filter((x) => x !== false)}
    />
  );
}

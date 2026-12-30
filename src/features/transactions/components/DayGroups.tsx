import { useMemo } from "react";
import type { Transaction, Category } from "../../../shared/types/IndexTypes";
import { useTranslation } from "react-i18next";
import { firestoreToDate, dateFormat, formatDay, formatWeekdayDayYear } from "../../../shared/utils/dates";
import styles from "../pages/css/TransactionPage.module.css";
import { computeFilterTotals } from "../filterTotals";
import { TransactionCard } from "./TransactionCard";

/** The page's records under the day they happened, newest first, each day with what it came to. */
export function DayGroups({ transactions, categories, formatCurrency, onView, flashClass }: { transactions: Transaction[]; categories: Category[]; formatCurrency: (n: number) => string; onView: (tx: Transaction) => void; flashClass: (id: string) => string }) {
  const { i18n } = useTranslation();
  const lang = i18n.resolvedLanguage ?? "en";
  const weekdayFmt = dateFormat("weekdayShort", lang);
  const days = useMemo(() => {
    const groups: { key: string; date: Date; rows: Transaction[] }[] = [];
    for (const tx of transactions) {
      const date = firestoreToDate(tx.date);
      const key = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
      const last = groups[groups.length - 1];
      if (last && last.key === key) last.rows.push(tx);
      else groups.push({ key, date, rows: [tx] });
    }
    return groups.map((day) => ({ ...day, net: computeFilterTotals(day.rows).net }));
  }, [transactions]);

  return (
    <>
      {days.map(({ net, ...day }) => {
        return (
          <section key={day.key} className={styles.dayGroup} aria-label={formatWeekdayDayYear(day.date, lang)}>
            <div className={styles.dayHead}>
              <span className={styles.dayName}>
                <span className={styles.dayWeekday}>{weekdayFmt.format(day.date)}</span> {formatDay(day.date, lang)}
              </span>
              <span style={{ color: net > 0 ? "var(--color-income-text)" : net < 0 ? "var(--color-expense-text)" : undefined }}>
                {net > 0 ? "+" : net < 0 ? "−" : ""}
                {formatCurrency(Math.abs(net))}
              </span>
            </div>
            <div className={styles.dayCards}>
              {day.rows.map((tx) => (
                <TransactionCard key={tx.id} tx={tx} categories={categories} formatCurrency={formatCurrency} onView={() => onView(tx)} flash={flashClass(tx.id)} />
              ))}
            </div>
          </section>
        );
      })}
    </>
  );
}

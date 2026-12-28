import type { ComponentProps, ReactNode } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { PaydayOutlook } from "../overviewTabs";
import { PaydayCard } from "./PaydayCard";
import { moneyOrigin } from "./paydayParts";
import { MoneyBreakdown, type AccountFigure } from "./MoneyBreakdown";

type Money = (n: number) => string;

/**
 * The money there is now, and whether it lasts until pay day, worked out by the Planner's own walk (`paydayOutlook`) in
 * the card the Planner opens with too (`PaydayCard`). The Overview's own is around it: adding banks, the note about older
 * records, the way to the Planner.
 */
export default function OverviewHero({
  balance,
  source,
  isLoading,
  banks,
  inGoals,
  outlook,
  now,
  formatCurrency,
  locale,
  bankStrip,
  accounts = [],
  month,
  around,
}: {
  balance: number;
  source?: "readings";
  isLoading: boolean;
  /** Banks and cash as the latest reading and the records since put them, goals included. */
  banks?: number;
  inGoals: number;
  outlook: PaydayOutlook;
  now: Date;
  formatCurrency: Money;
  locale: string;
  /** How fresh the banks reading is, inside the card it corrects rather than on a line of its own. */
  bankStrip?: ReactNode;
  /** Each bank and the cash as they stand now — only when the figure comes from the banks. */
  accounts?: AccountFigure[];
  /** The month so far, in and out; left out where `around` says it. */
  month?: { label: string; income: number; expenses: number; fromGoals: number };
  /** The wide screen's other cards (`PaydayCard`). */
  around?: ComponentProps<typeof PaydayCard>["around"];
}) {
  const { t } = useTranslation();

  return (
    <PaydayCard
      split
      around={around}
      label={t("overview.currentBalance")}
      figure={balance}
      origin={moneyOrigin(t, { source, banks, inGoals, formatCurrency })}
      // Until the banks have been read the figure is only as complete as the
      // history entered — and the place to fix that is the banks.
      action={
        source !== "readings" && !isLoading ? (
          <Link to="/accounts" className="btn btn-outline-secondary btn-sm flex-shrink-0">
            {t("overview.addBanks")}
          </Link>
        ) : undefined
      }
      // The reassurance that makes backfilling safe: those older records are
      // in the charts, they are simply not deducted twice.
      between={
        <>
          {!isLoading && (
            <MoneyBreakdown accounts={source === "readings" ? accounts : []} inGoals={inGoals} figure={balance} month={month} formatCurrency={formatCurrency} />
          )}
          {bankStrip}
        </>
      }
      // The way to the full walk, after the answer rather than beside it,
      // where it pushed the verdict onto two lines on a phone.
      footer={
        <div className="d-flex justify-content-between align-items-baseline gap-2 mt-2">
          {/* No pay day: the salary is set on «Έσοδα», where every screen reads it from. */}
          {!outlook.known ? (
            <Link to="/incomes/record" className="small text-decoration-none">
              {t("overview.setPayday")}
            </Link>
          ) : (
            <span />
          )}
          <Link to="/planner" className="small text-decoration-none flex-shrink-0">
            {t("overview.openPlanner")}
          </Link>
        </div>
      }
      outlook={outlook}
      now={now}
      isLoading={isLoading}
      formatCurrency={formatCurrency}
      locale={locale}
    />
  );
}

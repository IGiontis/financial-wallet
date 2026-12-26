import { useMemo } from "react";
import { Card, CardBody, Progress } from "reactstrap";
import { useTranslation } from "react-i18next";
import { useBills } from "../bills/useBills";
import { useDebts } from "../debts/useDebts";
import { useToday } from "../../shared/hooks/useToday";
import { committedMonthly, cushionLasts, cushionMonthly, EMERGENCY_MONTHS, emergencyTarget } from "./cushion";
import { useGrow } from "../../shared/motion/onArrival";

/**
 * «Μαξιλάρι ασφαλείας»: how long the money you can spend would carry the bills and the instalments. `available` is the
 * page's own «Διαθέσιμα» (no goal money in it), handed in so the two figures can never disagree.
 */
export function CushionCard({ available, formatCurrency }: { available: number; formatCurrency: (n: number) => string }) {
  const across = useGrow("across");
  const { t, i18n } = useTranslation();
  const { data: bills = [] } = useBills();
  const { data: debts = [] } = useDebts();
  // The app's one day: left open overnight, the bills and instalments move on with it.
  const now = useToday();

  // The goals' months are no part of it — see `cushionMonthly` — so none are passed.
  const committed = useMemo(() => committedMonthly(bills, [], debts, now), [bills, debts, now]);
  const monthly = cushionMonthly(committed);
  const target = emergencyTarget(committed);
  if (monthly <= 0) return null;

  const saved = Math.max(available, 0);
  const share = target > 0 ? Math.min(saved / target, 1) : 0;
  const lasts = cushionLasts(saved, monthly);
  const lastsText = !lasts
    ? ""
    : saved < 0.005
      ? t("cushion.none")
      : "days" in lasts
        ? t("cushion.lastsDays", { count: lasts.days })
        : t("cushion.lastsMonths", { count: lasts.months, months: new Intl.NumberFormat(i18n.resolvedLanguage ?? "en", { maximumFractionDigits: 1 }).format(lasts.months) });

  return (
    <Card className="mb-3">
      <CardBody>
        {/* The question first, then its answer in time ("8 days"), and only then the figures behind it. */}
        <div className="stat-head">{t("cushion.title")}</div>
        <p className="small text-body-secondary mb-2">{t("cushion.question")}</p>
        <div className="fw-bold mb-2" style={{ fontSize: "var(--stat-figure-size)", color: share >= 1 ? "var(--color-income-text)" : undefined }}>
          {lastsText}
        </div>
        <div ref={across}>
          <Progress value={share * 100} color="success" style={{ height: 6 }} aria-label={t("cushion.title")} />
        </div>
        <div className="small mt-1" style={{ fontVariantNumeric: "tabular-nums" }}>
          {t(share >= 1 ? "cushion.ofMet" : "cushion.of", { saved: formatCurrency(saved), target: formatCurrency(target), months: EMERGENCY_MONTHS })}
        </div>
        <p className="small text-body-secondary mb-0 mt-2">{t("cushion.note", { months: EMERGENCY_MONTHS, amount: formatCurrency(monthly) })}</p>
      </CardBody>
    </Card>
  );
}

export default CushionCard;

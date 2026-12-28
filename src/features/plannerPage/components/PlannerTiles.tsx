import { useState, type ReactNode, type Ref } from "react";
import { useTranslation } from "react-i18next";
import { isSameMonth } from "date-fns";
import { FiAlertTriangle, FiCalendar, FiCheckCircle, FiClock, FiXCircle } from "react-icons/fi";
import type { PlanMonth } from "../planMonthView";
import { ViewSwitch } from "../../../shared/components/ViewSwitch";

import type { PaydayOutlook } from "../../overview/overviewTabs";
import type { PlannerPlan } from "../plannerUtils";
import { PlannerPeriod, type PlannerPeriodProps, type PlannerView } from "./PlannerPeriod";
import { QuestionsLine } from "./QuestionsLine";
import { ZoomButton } from "../../../shared/components/ChartZoom";
import { BalanceScrub } from "./BalanceScrub";
import BalanceSheet from "./BalanceSheet";
import MonthFlowSheet from "./MonthFlowSheet";
import styles from "../css/PlannerPage.module.css";
import { dateFormat, startOfDay } from "../../../shared/utils/dates";
import { RollingFigure } from "../../../shared/motion/RollingFigure";
import { StepSlide } from "../../../shared/motion/StepSlide";

/** Which sheet a tile opens: the pay-day answer in full, or the whole period. */
export type PlannerSheet = "payday" | "period" | "questions";

export interface PlannerTilesProps extends PlannerPeriodProps {
  plan: PlannerPlan;
  outlook: PaydayOutlook;
  /** Counting from a figure of your own: the first tile says so. */
  scenario: boolean;
  /** Pay the plan is waiting to be told about. */
  questions: number;
  onOpen: (sheet: PlannerSheet) => void;
  formatCurrency: (n: number) => string;
  cardRef?: Ref<HTMLDivElement>;
  onView: (view: PlannerView) => void;
  /** The month's figures and line; undefined while the plan for it is not there. */
  monthData?: PlanMonth;
  /** Inside a window of its own (`PlannerGlance`), so with no card around it. */
  bare?: boolean;
}

/** The Planner at a glance: four figures and the line between them. A tile's eye opens the working behind it. */
export function PlannerTiles({ plan, outlook, horizon, onHorizon, scenario, questions, onOpen, now, formatCurrency, locale, cardRef, view, onView, month, onMonth, months, monthData, bare = false }: PlannerTilesProps) {
  const { t } = useTranslation();
  // The eye on the line: every day something lands, and what is left after it.
  const [chartOpen, setChartOpen] = useState(false);
  const dayDate = dateFormat("weekdayDay", locale);
  const shortDate = dateFormat("dayShort", locale);

  // The eve of pay day, as the answer is dated on the Overview: the figure is
  // what is left at the end of that day. Pay held on today has no eve.
  const eve = !outlook.known
    ? outlook.date
    : startOfDay(outlook.date).getTime() <= startOfDay(now).getTime()
      ? now
      : new Date(outlook.date.getFullYear(), outlook.date.getMonth(), outlook.date.getDate() - 1);
  const makesIt = outlook.lowest >= 0;
  const red = (n: number) => (n < 0 ? "var(--color-expense-text)" : undefined);
  const VerdictIcon = plan.verdict === "short" ? FiAlertTriangle : plan.verdict === "tight" ? FiClock : FiCheckCircle;

  // Each sheet is behind exactly one tile: the pay-day working behind «pay day», the whole period behind «you end with».
  const tiles: { key: string; label: string; value: string; color?: string; sub: string; sheet?: PlannerSheet; scenario?: boolean; icon?: ReactNode; iconColor?: string }[] = [
    {
      key: "now",
      label: t(scenario ? "planner.scenarioIf" : "planner.tileHave"),
      value: formatCurrency(plan.openingBalance),
      color: red(plan.openingBalance),
      sub: t(scenario ? "planner.tileHaveMine" : "planner.tileHaveBanks"),
      scenario,
    },
    {
      key: "payday",
      label: t(outlook.known ? "planner.tilePayday" : "planner.tileMonthEnd"),
      icon: makesIt ? <FiCheckCircle size={13} aria-hidden /> : <FiXCircle size={13} aria-hidden />,
      iconColor: makesIt ? "var(--color-income-text)" : "var(--color-expense-text)",
      value: formatCurrency(outlook.left),
      color: red(outlook.left),
      sub: dayDate.format(eve),
      sheet: "payday" as const,
    },
    {
      key: "lowest",
      label: t("planner.tileLowest"),
      icon: <VerdictIcon size={13} aria-hidden />,
      iconColor: plan.verdict === "ok" ? "var(--color-income-text)" : plan.verdict === "tight" ? "var(--color-goal-text)" : "var(--color-expense-text)",
      value: formatCurrency(plan.lowestBalance),
      color: red(plan.lowestBalance),
      sub: dayDate.format(plan.lowestOn),
    },
    {
      key: "end",
      label: t("planner.endWith"),
      value: formatCurrency(plan.endingBalance),
      color: red(plan.endingBalance),
      sub: dayDate.format(plan.end),
      sheet: "period" as const,
    },
  ];

  // «Μήνας»: the month list's own figures; this month starts from today. Only «Μπαίνουν» and «Βγαίνουν» open a list.
  const isMonth = view === "month" && !!monthData;
  const [flow, setFlow] = useState<"in" | "out" | null>(null);
  const monthTiles: { key: string; label: string; value: string; color?: string; flow?: "in" | "out" }[] = monthData
    ? [
        { key: "start", label: t(isSameMonth(month, now) ? "planner.monthFromToday" : "planner.monthStart"), value: formatCurrency(monthData.slice.carried), color: red(monthData.slice.carried) },
        { key: "in", label: t("planner.monthIn"), value: `+${formatCurrency(monthData.in)}`, color: "var(--color-income-text)", flow: "in" },
        { key: "out", label: t("planner.monthOut"), value: `−${formatCurrency(monthData.out)}`, color: undefined, flow: "out" },
        { key: "end", label: t("planner.monthEnd"), value: formatCurrency(monthData.slice.close), color: red(monthData.slice.close) },
      ]
    : [];
  const shown = isMonth ? monthData!.view : plan;

  return (
    <section ref={cardRef} className={bare ? undefined : "card"} aria-label={t("planner.glance")} data-tour={bare ? undefined : "planner-glance"}>
      <div className={bare ? undefined : "card-body p-3 p-sm-4"}>
        {/* «Διάστημα» the window the horizon sets, «Μήνας» one month of it, any month up to the farthest a plan reaches. */}
        <div className="mb-2">
          <ViewSwitch
            block
            label={t("planner.viewLabel")}
            value={view}
            onChange={onView}
            options={[
              { id: "range", label: t("planner.viewRange"), icon: FiClock },
              { id: "month", label: t("planner.viewMonth"), icon: FiCalendar },
            ]}
          />
        </div>

        {view === "range" && (
          <div className="d-flex justify-content-between align-items-center gap-2">
            <span className={styles.label}>{t("planner.wholePeriod")}</span>
            <span className="small text-body-secondary">
              {shortDate.format(plan.start)} – {dayDate.format(plan.end)}
            </span>
          </div>
        )}
        <PlannerPeriod view={view} horizon={horizon} onHorizon={onHorizon} month={month} onMonth={onMonth} months={months} now={now} locale={locale} />

        <QuestionsLine count={questions} onOpen={() => onOpen("questions")} />

        {isMonth ? (
          <StepSlide at={month.getTime()}>
            <div className={styles.tiles}>
              {monthTiles.map((tile) => (
                <div key={tile.key} className={styles.tile}>
                  <span className={styles.tileHead}>
                    <span className={styles.tileLabel}>{tile.label}</span>
                    {tile.flow && <ZoomButton onClick={() => setFlow(tile.flow!)} label={t("planner.tileOpen", { label: tile.label, value: tile.value })} className={styles.tileEye} />}
                  </span>
                  <span className={styles.tileValue} style={{ color: tile.color }}>
                    <RollingFigure>{tile.value}</RollingFigure>
                  </span>
                </div>
              ))}
            </div>
            <p className="small text-body-secondary mt-2 mb-0">
              {t("planner.monthLowest", { amount: formatCurrency(monthData!.slice.lowest), date: dayDate.format(monthData!.slice.lowestOn) })}
            </p>
          </StepSlide>
        ) : (
        <div className={styles.tiles}>
          {tiles.map((tile) => (
            // The eye opens the working, as on every chart: the tile itself is a figure to read.
            <div key={tile.key} className={`${styles.tile} ${tile.scenario ? styles.tileScenario : ""}`}>
              <span className={styles.tileHead}>
                <span className={styles.tileLabel}>
                  {tile.icon && <span style={{ color: tile.iconColor }}>{tile.icon}</span>}
                  {tile.label}
                </span>
                {tile.sheet && <ZoomButton onClick={() => onOpen(tile.sheet!)} label={t("planner.tileOpen", { label: tile.label, value: tile.value })} className={styles.tileEye} />}
              </span>
              <span className={styles.tileValue} style={{ color: tile.color }}>
                <RollingFigure>{tile.value}</RollingFigure>
              </span>
              <span className={styles.tileSub}>{tile.sub}</span>
            </div>
          ))}
        </div>
        )}

        <div className={styles.chartHead}>
          <span className={styles.label}>{t("planner.balanceTitle")}</span>
          <ZoomButton onClick={() => setChartOpen(true)} label={t("planner.daysTitle")} />
        </div>
        {/* Keyed by the window: a selected day was an index into the old one. */}
        <BalanceScrub key={`${view}-${shown.start.getTime()}-${shown.end.getTime()}`} plan={shown} formatCurrency={formatCurrency} locale={locale} />
      </div>
      {chartOpen && <BalanceSheet plan={shown} onClose={() => setChartOpen(false)} formatCurrency={formatCurrency} locale={locale} />}
      {flow && isMonth && <MonthFlowSheet side={flow} month={monthData!} monthDate={month} now={now} formatCurrency={formatCurrency} locale={locale} onClose={() => setFlow(null)} />}
    </section>
  );
}

export default PlannerTiles;

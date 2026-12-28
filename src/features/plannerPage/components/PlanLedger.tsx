import { Fragment, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { FiEye, FiEyeOff, FiPlus } from "react-icons/fi";
import { ViewSwitch } from "../../../shared/components/ViewSwitch";
import styles from "../css/PlannerPage.module.css";
import { round2 } from "../../../shared/utils/rounding";
import { RollingFigure } from "../../../shared/motion/RollingFigure";
import { useGrow } from "../../../shared/motion/onArrival";

/** One line of the plan, ready to show. */
export interface LedgerItem {
  id: string;
  label: string;
  /** Where it comes from, on the money-out side: «Πάγια», «Δικά μου»… */
  group?: string;
  /** A part of that group, «2027» for the goals due then: named only when the group has more than one. */
  part?: string;
  /** Signed total across the window; zero while it is off. */
  total: number;
  enabled: boolean;
  /** False for a line with nothing in the window to switch — a payment outside the months shown. */
  canToggle: boolean;
  /** Shown instead of the total for a line that cannot be switched: its amount, and why it does not count. */
  aside?: { amount: string; tag: string; hint: string };
  /** The "›": its card, its editor or its details. */
  onOpen?: () => void;
  openLabel?: string;
  /** Or a page of its own, for what is changed elsewhere. */
  link?: { to: string; label: string };
  /** A line with categories: what this month has spent of its limit. */
  limit?: { spent: number; of: number; text: string };
}

type Side = "in" | "out";

/**
 * What comes in, what goes out and what is left, added up from the rows below. A tap on a row opens it; only the eye
 * at its end puts it in or takes it out of the plan.
 */
export function PlanLedger({
  inItems,
  outItems,
  months,
  monthsLabel,
  formatCurrency,
  onToggle,
  onAddIn,
  onAddOut,
  inFooter,
  flash,
}: {
  inItems: LedgerItem[];
  outItems: LedgerItem[];
  /** How many months the window covers, for the line under the figures: the number for the plural, and as written. */
  months: number;
  monthsLabel: string;
  formatCurrency: (n: number) => string;
  onToggle: (id: string) => void;
  onAddIn: () => void;
  onAddOut: () => void;
  /** Under the money-in list: where incomes are changed, or the empty state. */
  inFooter?: ReactNode;
  /** The saved flash for a line just added or edited (`useSavedFlash`). */
  flash?: (id: string) => string;
}) {
  const across = useGrow("across");
  const { t } = useTranslation();
  const [side, setSide] = useState<Side>("in");

  const sum = (items: LedgerItem[]) => round2(items.reduce((total, item) => total + item.total, 0));
  const totalIn = sum(inItems);
  const totalOut = -sum(outItems);
  const net = round2(totalIn - totalOut);
  const scale = totalIn + totalOut;
  const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${formatCurrency(Math.abs(n))}`;
  const items = side === "in" ? inItems : outItems;

  return (
    <div className={styles.scale}>
      <div className={styles.scaleFigures}>
        <div>
          <span className={styles.scaleLabel}>{t("planner.ledgerIn")}</span>
          <span className={`${styles.scaleValue} ${styles.scaleIncome}`}><RollingFigure>{signed(totalIn)}</RollingFigure></span>
        </div>
        <div>
          <span className={styles.scaleLabel}>{t("planner.ledgerOut")}</span>
          <span className={`${styles.scaleValue} ${styles.scaleExpense}`}><RollingFigure>{signed(-totalOut)}</RollingFigure></span>
        </div>
        <div>
          <span className={styles.scaleLabel}>{t("planner.ledgerLeft")}</span>
          <span className={`${styles.scaleValue} ${net < 0 ? styles.scaleExpense : ""}`}><RollingFigure>{signed(net)}</RollingFigure></span>
        </div>
      </div>
      {/* In against out, as two lengths of one bar. */}
      <div ref={across} className={styles.scaleBar} aria-hidden>
        <span className={styles.scaleBarIn} style={{ width: `${scale > 0 ? (totalIn / scale) * 100 : 50}%` }} />
        <span className={styles.scaleBarOut} style={{ width: `${scale > 0 ? (totalOut / scale) * 100 : 50}%` }} />
      </div>
      <p className={styles.scaleWindow}>{t("planner.ledgerWindow", { count: months, months: monthsLabel })}</p>

      <ViewSwitch
        block
        className={styles.scaleSwitch}
        label={t("planner.paneNumbers")}
        value={side}
        onChange={setSide}
        options={[
          { id: "in", label: `${t("planner.ledgerIn")} · ${inItems.length}` },
          { id: "out", label: `${t("planner.ledgerOut")} · ${outItems.length}` },
        ]}
      />

      <div>
        {items.length === 0 && side === "out" && <p className={styles.scaleEmpty}>{t("planner.ledgerEmptyOut")}</p>}
        {runsOf(items, "group").map(({ name: group, rows }) => (
          <section key={group ?? "-"} aria-label={group}>
            {/* A title, a rule and the group's own total, then its rows: «Πάγια ─── −317,98 €». */}
            {group && (
              <div className={styles.scaleHeading}>
                <span>{group}</span>
                <span className={styles.scaleHeadingRule} aria-hidden />
                <span className={styles.scaleHeadingTotal}><RollingFigure>{signed(sum(rows))}</RollingFigure></span>
              </div>
            )}
            {/* A column of rows on a phone; from a laptop up, small boxes that wrap. */}
            {runsOf(rows, "part").map(({ name, rows: own }, _, parts) => (
              <Fragment key={name ?? "-"}>
                {name && parts.length > 1 && (
                  <div className={styles.scalePart}>
                    <span>{name}</span>
                    <span className={styles.scaleHeadingTotal}><RollingFigure>{signed(sum(own))}</RollingFigure></span>
                  </div>
                )}
                <div className={styles.scaleCards}>{own.map(renderItem)}</div>
              </Fragment>
            ))}
          </section>
        ))}
        {side === "in" && inFooter}
      </div>

      <button type="button" className={`${styles.scaleAdd} ${side === "in" ? styles.scaleAddIn : styles.scaleAddOut}`} onClick={side === "in" ? onAddIn : onAddOut}>
        <FiPlus aria-hidden /> {t(side === "in" ? "planner.addOneOff" : "planner.addExpenseLine")}
      </button>
    </div>
  );

  function renderItem(item: LedgerItem) {
    const body = (
      <>
        <span className={styles.scaleName}>
          {item.label}
          {item.aside && (
            <span className={styles.oneOffTag} title={item.aside.hint}>
              {item.aside.tag}
            </span>
          )}
          {item.limit && (
            <span className={`${styles.scaleLimit} ${item.limit.spent > item.limit.of + 0.005 ? styles.scaleLimitOver : ""}`}>
              <span className={styles.scaleLimitTrack} aria-hidden>
                <span ref={across} style={{ width: `${item.limit.of > 0 ? Math.min((item.limit.spent / item.limit.of) * 100, 100) : 100}%` }} />
              </span>
              {item.limit.text}
            </span>
          )}
        </span>
        <span className={`${styles.scaleAmount} ${!item.enabled || !item.canToggle ? "" : item.total > 0 ? styles.scaleIncome : item.total < 0 ? styles.scaleExpense : ""}`}>
          {!item.canToggle ? item.aside?.amount : item.enabled ? signed(item.total) : t("planner.ledgerOffShort")}
        </span>
      </>
    );

    return (
      <div key={item.id} className={`${styles.scaleRow} ${item.enabled || !item.canToggle ? "" : styles.scaleRowOff} ${flash?.(item.id) ?? ""}`}>
        {/* The row is the way in: what it is, and what it is made of. */}
        {item.link ? (
          <Link to={item.link.to} className={styles.scaleToggle} aria-label={item.link.label}>
            {body}
          </Link>
        ) : item.onOpen ? (
          <button type="button" className={styles.scaleToggle} onClick={item.onOpen} aria-label={item.openLabel}>
            {body}
          </button>
        ) : (
          <span className={`${styles.scaleToggle} ${styles.scaleStatic}`}>{body}</span>
        )}
        {/* The eye: open when it counts, shut when it does not. */}
        {item.canToggle ? (
          <button
            type="button"
            role="switch"
            aria-checked={item.enabled}
            className={`${styles.scaleOpen} ${styles.scaleEye} ${item.enabled ? styles.scaleEyeOn : ""}`}
            onClick={() => onToggle(item.id)}
            aria-label={t(item.enabled ? "planner.eyeTakeOut" : "planner.eyePutIn", { name: item.label })}
            title={t(item.enabled ? "planner.eyeTakeOut" : "planner.eyePutIn", { name: item.label })}
          >
            {item.enabled ? <FiEye aria-hidden /> : <FiEyeOff aria-hidden />}
          </button>
        ) : (
          <span className={styles.scaleOpen} aria-hidden />
        )}
      </div>
    );
  }
}

/** Rows in runs of the same group, or part of one, in the order they first appear. */
function runsOf(items: LedgerItem[], by: "group" | "part"): { name?: string; rows: LedgerItem[] }[] {
  const runs: { name?: string; rows: LedgerItem[] }[] = [];
  for (const item of items) {
    const run = runs.find((r) => r.name === item[by]);
    if (run) run.rows.push(item);
    else runs.push({ name: item[by], rows: [item] });
  }
  return runs;
}

export default PlanLedger;

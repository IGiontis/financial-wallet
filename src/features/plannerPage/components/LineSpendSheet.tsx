import { useMemo, useState } from "react";
import { Modal, ModalBody, ModalHeader } from "reactstrap";
import { ActionButton } from "../../../shared/buttons";
import { DeleteButton } from "../../../shared/components/DeleteButton";
import { DialogFooter } from "../../../shared/components/DialogFooter";
import { useTranslation } from "react-i18next";
import { addMonths, differenceInCalendarDays, endOfMonth, isSameMonth, startOfMonth } from "date-fns";
import { FiChevronDown, FiChevronLeft, FiChevronRight, FiEdit2 } from "react-icons/fi";
import { categoryLabel } from "../../../shared/utils/categories";
import type { Category, Transaction } from "../../../shared/types/IndexTypes";
import { firestoreToDate, dateFormat } from "../../../shared/utils/dates";
import { lineMonthRecords, lineMonthSpend } from "../lineSpending";
import type { BudgetLine } from "../plannerUtils";
import styles from "../css/PlannerPage.module.css";
import press from "../../../shared/css/PressArea.module.css";
import { StepSlide } from "../../../shared/motion/StepSlide";
import { useGrow } from "../../../shared/motion/onArrival";

/** How far back the months go: two years of what a limit took is plenty to compare with. */
const MONTHS_BACK = 24;
/** How many records an opened category shows before «Δείξε άλλες»: a month of groceries can be forty. */
const PAGE = 8;

/**
 * A line with categories, opened: what its month has taken against its limit, category by category, each opening on
 * its records. It opens on the month picked; a month to come has spent nothing yet and says how much it has.
 */
export function LineSpendSheet({
  line,
  categories,
  transactions,
  now,
  formatCurrency,
  locale,
  onEdit,
  onDelete,
  onClose,
  initialMonth,
  billsInside,
  kept,
}: {
  line: BudgetLine;
  categories: Category[];
  transactions: Transaction[];
  now: Date;
  formatCurrency: (n: number) => string;
  locale: string;
  onEdit: () => void;
  /** Once confirmed: the line goes, and this sheet with it. */
  onDelete: () => void;
  onClose: () => void;
  /** The month to open on; this one when absent. */
  initialMonth?: Date;
  /** The Planner's: what bills in its categories still take of a month not over yet — see `billsStillInside`. */
  billsInside?: (month: Date) => number;
  /** The Planner's: what the plan still keeps of it for the rest of this month (`PlanRow.kept`). */
  kept?: number;
}) {
  const across = useGrow("across");
  const { t } = useTranslation();
  const [month, setMonth] = useState(() => startOfMonth(initialMonth ?? now));
  const thisMonth = isSameMonth(month, now);
  // No further on than this month, or the one it was opened on if that is later.
  const latest = initialMonth && initialMonth > now ? startOfMonth(initialMonth) : startOfMonth(now);
  const toCome = month > startOfMonth(now);
  const unpaidBills = thisMonth || toCome ? (billsInside?.(month) ?? 0) : 0;
  const oldest = addMonths(startOfMonth(now), -MONTHS_BACK);
  const monthFmt = useMemo(() => dateFormat("monthYear", locale), [locale]);

  const spend = useMemo(() => lineMonthSpend(line, transactions, month), [line, transactions, month]);
  const limit = line.amount;
  const over = spend.total > limit + 0.005;
  const left = Math.max(limit - spend.total, 0);
  // What the plan keeps nothing for: it is more than the days to come would take.
  const freed = left - unpaidBills - (kept ?? 0);
  const share = limit > 0 ? Math.min((spend.total / limit) * 100, 100) : 0;
  const byId = new Map(categories.map((c) => [c.id, c]));
  const records = useMemo(() => lineMonthRecords(line, transactions, month), [line, transactions, month]);
  // Which categories are open, and how many of each one's records show. A new
  // month starts closed again: its records are other ones.
  const [open, setOpen] = useState<{ month: number; shown: Record<string, number> }>({ month: month.getTime(), shown: {} });
  const shown = open.month === month.getTime() ? open.shown : {};
  const setShown = (categoryId: string, n: number | undefined) => {
    const next = { ...shown };
    if (n === undefined) delete next[categoryId];
    else next[categoryId] = n;
    setOpen({ month: month.getTime(), shown: next });
  };
  const dayFmt = useMemo(() => dateFormat("dayShort", locale), [locale]);

  return (
    <Modal isOpen toggle={onClose} centered scrollable>
      <ModalHeader toggle={onClose}>{line.label}</ModalHeader>
      <ModalBody>
        <div className="d-flex justify-content-between align-items-center mb-2">
          <ActionButton intent="link" size="sm" className={`p-1 ${press.area}`} onClick={() => setMonth(addMonths(month, -1))} disabled={month <= oldest} aria-label={t("planner.monthPrev")}>
            <FiChevronLeft aria-hidden />
          </ActionButton>
          <span className="fw-semibold text-capitalize">
            <StepSlide inline at={month.getTime()}>
              {monthFmt.format(month)}
            </StepSlide>
          </span>
          <ActionButton intent="link" size="sm" className={`p-1 ${press.area}`} onClick={() => setMonth(addMonths(month, 1))} disabled={month >= latest} aria-label={t("planner.monthNext")}>
            <FiChevronRight aria-hidden />
          </ActionButton>
        </div>

        <StepSlide at={month.getTime()}>
          <div>{t("planner.lineSpentOf", { spent: formatCurrency(spend.total), limit: formatCurrency(limit) })}</div>
          <div className={styles.lineSpendBar} aria-hidden>
            <span ref={across} style={{ width: `${share}%`, background: over ? "var(--expense-fill)" : "var(--income-fill)" }} />
          </div>
          <div className="small text-body-secondary mb-3">
            {over
              ? t("planner.lineOverBy", { amount: formatCurrency(spend.total - limit) })
              : t(thisMonth || toCome ? "planner.lineLeftThisMonth" : "planner.lineLeftThen", { amount: formatCurrency(left) })}
            {unpaidBills > 0 && <div>{t("planner.lineBillsInside", { amount: formatCurrency(unpaidBills) })}</div>}
            {thisMonth && kept !== undefined && left - unpaidBills > 0.005 && (
              <div>{freed > 0.005 ? t("planner.lineFreed", { kept: formatCurrency(kept), freed: formatCurrency(freed), count: differenceInCalendarDays(endOfMonth(now), now) + 1 }) : t("planner.lineKept")}</div>
            )}
          </div>

          <ul className={styles.lineSpendList} aria-label={t("planner.lineByCategory")}>
            {spend.byCategory.map(({ categoryId, amount, count }) => {
              const category = byId.get(categoryId);
              const name = categoryLabel(category?.name, t) || "—";
              const rows = records.get(categoryId) ?? [];
              const limitShown = shown[categoryId];
              const expanded = limitShown !== undefined;
              const panelId = `line-cat-${categoryId}`;
              return (
                <li key={categoryId}>
                  <button
                    type="button"
                    className={styles.lineSpendHead}
                    aria-expanded={expanded}
                    aria-controls={expanded ? panelId : undefined}
                    disabled={count === 0}
                    onClick={() => setShown(categoryId, expanded ? undefined : PAGE)}
                  >
                    <span className={styles.lineSpendName}>
                      <span aria-hidden>{category?.icon ?? "•"}</span> {name} <span className="text-body-secondary">({count})</span>
                    </span>
                    <span className={styles.lineSpendAmount}>
                      {formatCurrency(amount)}
                      {spend.total > 0 && <span className="text-body-secondary small"> · {Math.round((amount / spend.total) * 100)}%</span>}
                    </span>
                    <FiChevronDown size={15} className={`${styles.lineSpendChevron} ${expanded ? styles.lineSpendChevronOpen : ""}`} aria-hidden />
                  </button>
                  {expanded && (
                    <div id={panelId}>
                      <ul className={styles.lineSpendRecords} aria-label={name}>
                        {rows.slice(0, limitShown).map((tx) => (
                          <li key={tx.id}>
                            <span className={styles.lineSpendRecordName}>{tx.description?.trim() || name}</span>
                            <span className={styles.lineSpendRecordDate}>{dayFmt.format(firestoreToDate(tx.date))}</span>
                            <span className={styles.lineSpendAmount}>{formatCurrency(Math.abs(tx.amount))}</span>
                          </li>
                        ))}
                      </ul>
                      {rows.length > limitShown && (
                        <ActionButton intent="link" size="sm" className={styles.lineSpendMore} onClick={() => setShown(categoryId, limitShown + PAGE)}>
                          {t("planner.lineShowMore", { count: Math.min(PAGE, rows.length - limitShown) })}
                        </ActionButton>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </StepSlide>
      </ModalBody>
      <DialogFooter remove={<DeleteButton onClick={onDelete} what={line.label || undefined} />}>
        <ActionButton intent="confirm" onClick={onEdit}>
          <FiEdit2 size={14} className="me-1" aria-hidden />
          {t("planner.editEntry")}
        </ActionButton>
      </DialogFooter>
    </Modal>
  );
}

export default LineSpendSheet;

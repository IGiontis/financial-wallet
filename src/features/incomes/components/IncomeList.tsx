import { ActionButton } from "../../../shared/buttons";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { FiCalendar, FiCheck, FiCreditCard, FiEdit2, FiInfo, FiPauseCircle, FiRepeat, FiRotateCcw, FiShuffle, FiSliders, FiTrash2 } from "react-icons/fi";
import type { IconType } from "react-icons";
import { MENU_DIVIDER, RowMenu, type RowMenuEntry } from "../../../shared/components/RowMenu";
import { currentPause } from "../../bills/billsUtils";
import { isActiveIncome, isSettled, type Income, type IncomeRow, type IncomeStatus, type MonthSummary, type RowSection } from "../incomesUtils";
import { useIncomeIcon } from "./incomeIconContext";
import { incomeEndText, incomeStartText, shortSchedule, statusTag, type IncomeFormats } from "../incomeText";
import styles from "../css/IncomesPage.module.css";
import { startOfDay } from "../../../shared/utils/dates";
import { round2 } from "../../../shared/utils/rounding";
import { RollingFigure } from "../../../shared/motion/RollingFigure";

// «Περιμένεις» first, what is late at the top with its button; then «Ήρθαν», each with the day it came; then whatever is
// not this month's.

export interface IncomeListActions {
  onOpen: (income: Income) => void;
  onArrive: (income: Income, status: IncomeStatus) => void;
  /** «Ήταν ήδη στην τράπεζα;» — true for «Ναι, ήταν μέσα». */
  onBankAnswer: (income: Income, status: IncomeStatus, yes: boolean) => void;
  /** «Βάλε μέρα» on an income carried over without one. */
  onSetDay: (income: Income) => void;
  onEdit: (income: Income) => void;
  onRestore: (income: Income) => void;
  /** Asks first. */
  onDelete: (income: Income) => void;
  /** «Αυτή τη φορά…»: another day, another amount, or not at all. */
  onThisTime: (income: Income, status: IncomeStatus) => void;
  /** Whether there is an «Ήρθε» to take back, and taking it back (asks first). */
  canUndoArrival: (income: Income) => boolean;
  onUndoArrival: (income: Income) => void;
  /** The saved flash for an income just added, edited or marked arrived (`useSavedFlash`). */
  flash?: (id: string) => string;
}

interface ListProps extends IncomeListActions {
  rows: IncomeRow[];
  archived: Income[];
  nextMonth: MonthSummary;
  nextMonthDate: Date;
  incomes: Map<string, Income>;
  formatCurrency: (n: number) => string;
  accountName: (id: string | undefined) => string | undefined;
  lastReadingAt?: Date;
  f: IncomeFormats;
  now: Date;
}

const SECTIONS: { key: RowSection; title: string; tone: string }[] = [
  { key: "waiting", title: "incomes.list.waiting", tone: styles.toneWaiting },
  { key: "arrived", title: "incomes.list.arrived", tone: styles.toneArrived },
  { key: "later", title: "incomes.list.later", tone: styles.toneQuiet },
];

const sum = (list: number[]) => round2(list.reduce((a, b) => a + b, 0));

/**
 * The ⋮ on a row: everything that can be done to the income without opening its card, which is for reading; delete last and
 * in red.
 */
function lineMenu(income: Income, t: TFunction, actions: IncomeListActions, options: { arrive?: () => void; thisTime?: IncomeStatus } = {}): RowMenuEntry[] {
  const archived = !isActiveIncome(income);
  const { thisTime, arrive } = options;
  return [
    ...(arrive ? [{ label: t("incomes.arrive"), icon: <FiCheck aria-hidden />, onSelect: arrive }] : []),
    { label: t("incomes.actions.details"), icon: <FiInfo aria-hidden />, onSelect: () => actions.onOpen(income) },
    ...(archived
      ? [{ label: t("incomes.card.restore"), icon: <FiRotateCcw aria-hidden />, onSelect: () => actions.onRestore(income) }]
      : [
          { label: t("common.edit"), icon: <FiEdit2 aria-hidden />, onSelect: () => actions.onEdit(income) },
          ...(thisTime ? [{ label: t("incomes.actions.thisTime"), icon: <FiSliders aria-hidden />, onSelect: () => actions.onThisTime(income, thisTime) }] : []),
          ...(actions.canUndoArrival(income) ? [{ label: t("incomes.actions.undoArrival"), icon: <FiRotateCcw aria-hidden />, onSelect: () => actions.onUndoArrival(income) }] : []),
        ]),
    MENU_DIVIDER,
    { label: t("common.delete"), icon: <FiTrash2 aria-hidden />, onSelect: () => actions.onDelete(income), danger: true },
  ];
}

/** What a chip says, which sets its colour: the same kind of fact is the same colour on every row. */
type TagKind = "when" | "schedule" | "account" | "variable" | "pause" | "more" | "start";

interface Tag {
  icon: IconType;
  text: string;
  kind: TagKind;
}

/** A row's facts as small chips rather than one run of grey text. */
function Tags({ pill, tags }: { pill?: { text: string; tone: string }; tags: Tag[] }) {
  return (
    <span className={styles.tags}>
      {pill && <span className={`${styles.pill} ${styles[`pill_${pill.tone}`]}`}>{pill.text}</span>}
      {tags.map(({ icon: Icon, text, kind }) => (
        <span key={text} className={`${styles.tag} ${styles[`tag_${kind}`]}`}>
          <Icon aria-hidden />
          {text}
        </span>
      ))}
    </span>
  );
}

export function IncomeList(props: ListProps) {
  const { t } = useTranslation();
  const iconOf = useIncomeIcon();
  const { rows, archived, nextMonth, nextMonthDate, incomes, formatCurrency, f } = props;
  const first = nextMonth.items[0];

  return (
    <div>
      {SECTIONS.map((section) => {
        const inSection = rows.filter((r) => r.section === section.key);
        if (inSection.length === 0) return null;
        const total =
          section.key === "waiting"
            ? sum(inSection.flatMap((r) => r.open.map((s) => s.expected)))
            : section.key === "arrived"
              ? sum(inSection.flatMap((r) => r.settled.map((s) => s.arrival?.amount ?? 0)))
              : undefined;
        const approximate = section.key === "waiting" && inSection.some((r) => r.open.some((s) => s.approximate));
        return (
          <section key={section.key} className="mb-3" aria-label={t(section.title)}>
            <div className={styles.section}>
              <span className={`${styles.sectionTitle} ${section.tone}`}>
                {t(section.title)} · {inSection.length}
              </span>
              {total !== undefined && (
                <span className={`${styles.sectionTotal} ${section.tone}`}>
                  {approximate ? "≈" : ""}
                  <RollingFigure>{formatCurrency(total)}</RollingFigure>
                </span>
              )}
            </div>
            <div className={styles.lines}>
              {inSection.map((row) => (
                <IncomeLine key={row.income.id} row={row} {...props} />
              ))}
            </div>
          </section>
        );
      })}

      {first && (
        <div className={`${styles.nextMonth} mb-3`}>
          <div className="d-flex justify-content-between align-items-baseline gap-2">
            <span className="fw-semibold" style={{ fontSize: "var(--fs-text)" }}>
              {f.monthName(nextMonthDate)}
            </span>
            <span className="fw-bold" style={{ fontVariantNumeric: "tabular-nums" }}>
              {nextMonth.approximate ? "≈" : ""}
              <RollingFigure>{formatCurrency(nextMonth.total)}</RollingFigure>
            </span>
          </div>
          <div className="text-body-secondary" style={{ fontSize: "var(--fs-small)" }}>
            {t("incomes.list.nextMonthSub", { count: nextMonth.count, name: incomes.get(first.incomeId)?.name ?? "", date: f.weekdayDate.format(first.expectedDate) })}
          </div>
        </div>
      )}

      {archived.length > 0 && (
        <section className="mb-3" aria-label={t("incomes.list.archived")}>
          <div className={styles.section}>
            <span className={`${styles.sectionTitle} ${styles.toneQuiet}`}>
              {t("incomes.list.archived")} · {archived.length}
            </span>
          </div>
          <div className={styles.lines}>
            {archived.map((income) => (
              <div key={income.id} className={`${styles.lineWrap} ${styles.lineQuiet}`}>
                <div className={styles.line}>
                  <button type="button" className={styles.lineButton} onClick={() => props.onOpen(income)}>
                    <span className={styles.lineIcon} aria-hidden>
                      {iconOf(income)}
                    </span>
                    <span className={styles.lineMain}>
                      <span className={styles.lineName}>{income.name}</span>
                      <Tags tags={[{ icon: FiRepeat, text: shortSchedule(income, t, f), kind: "schedule" }]} />
                    </span>
                    <span className={styles.lineAmount}><RollingFigure>{formatCurrency(income.amount)}</RollingFigure></span>
                  </button>
                  <RowMenu label={t("incomes.actions.menu", { name: income.name })} className={styles.lineMenu} entries={lineMenu(income, t, props)} />
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function IncomeLine(props: ListProps & { row: IncomeRow }) {
  const { row, formatCurrency, accountName, lastReadingAt, f, now, onOpen, onArrive, onBankAnswer, onSetDay } = props;
  const { t } = useTranslation();
  const iconOf = useIncomeIcon();
  const { income, focus, section, next } = row;
  const tag = focus ? statusTag(focus, t, f) : undefined;
  const account = accountName(income.accountId);
  const approx = focus?.approximate ? "≈" : "";
  const pause = currentPause(income, now);
  const starts = incomeStartText(income, now, t, f);

  const tags: Tag[] = [];
  let amount: string;
  if (section === "arrived") {
    amount = formatCurrency(sum(row.settled.map((s) => s.arrival?.amount ?? 0)));
    tags.push({ icon: FiRepeat, text: shortSchedule(income, t, f), kind: "schedule" });
    if (next) tags.push({ icon: FiCalendar, text: t("incomes.list.next", { date: f.dayMonth.format(next.expectedDate) }), kind: "when" });
  } else if (section === "waiting" && focus) {
    amount = `${approx}${formatCurrency(focus.expected)}`;
    // Asked about one not due yet — next month's rent inside its ten days — is
    // "for" its day, not "was for" it.
    if (focus.state === "late" || focus.state === "ask") {
      tags.push({ icon: FiCalendar, text: t(focus.expectedDate < startOfDay(now) ? "incomes.list.wasFor" : "incomes.list.dueOn", { date: f.dayMonth.format(focus.expectedDate) }), kind: "when" });
    } else {
      tags.push({ icon: FiRepeat, text: shortSchedule(income, t, f), kind: "schedule" });
    }
    if (income.variable) tags.push({ icon: FiShuffle, text: t("incomes.list.variableMean", { amount: formatCurrency(focus.expected) }), kind: "variable" });
    if (row.open.length > 1) tags.push({ icon: FiCalendar, text: t("incomes.list.moreOpen", { count: row.open.length - 1 }), kind: "more" });
  } else {
    amount = `${income.variable ? "≈" : ""}${formatCurrency(focus?.expected ?? income.amount)}`;
    const upcoming = focus && !isSettled(focus) && focus.state !== "skipped" && focus.state !== "missed" ? focus : next;
    // Not running yet: when it starts, plainly — «Επόμενη 1 Μαρ» read as one more of a running income.
    if (starts) tags.push({ icon: FiCalendar, text: starts, kind: "start" });
    else if (pause?.state === "paused" && pause.to) tags.push({ icon: FiPauseCircle, text: t("incomes.list.pausedUntil", { month: f.monthYearShort.format(pause.to) }), kind: "pause" });
    else if (pause?.state === "ended") tags.push({ icon: FiPauseCircle, text: t("incomes.list.stopped"), kind: "pause" });
    else if (upcoming) tags.push({ icon: FiCalendar, text: t("incomes.list.nextOn", { date: f.dayMonth.format(upcoming.expectedDate) }), kind: "when" });
    else tags.push({ icon: FiRepeat, text: shortSchedule(income, t, f), kind: "schedule" });
  }
  // Its last month, where it has one still to come.
  const ends = incomeEndText(income, now, t, f);
  if (ends) tags.push({ icon: FiPauseCircle, text: ends, kind: "pause" });
  // Where it lands, in every section: it was only on the ones waiting, so an
  // income already in, or still to come, never said which card it goes to.
  if (account) tags.push({ icon: FiCreditCard, text: account, kind: "account" });
  // The time «Αυτή τη φορά…» speaks about: this one while it is open (a "not
  // this time" included, so it can be taken back), else the next.
  const thisTime = focus && !isSettled(focus) ? focus : next;

  // The bank question and «Ήρθε» never sit on the same row: the question's own
  // «Ναι» opens the same sheet, dated before the reading.
  const asking = section === "waiting" && focus?.state === "ask";
  const canArrive = section === "waiting" && focus?.canArrive && !asking;

  return (
    <div className={`${styles.lineWrap} ${section === "later" ? styles.lineQuiet : ""} ${props.flash?.(income.id) ?? ""}`} data-tour="income-line">
      <div className={styles.line}>
        <button type="button" className={styles.lineButton} onClick={() => onOpen(income)} aria-label={t("incomes.list.openCard", { name: income.name })}>
          <span className={styles.lineIcon} aria-hidden>
            {iconOf(income)}
          </span>
          <span className={styles.lineMain}>
            <span className={styles.lineName}>{income.name}</span>
            <Tags pill={tag && (section !== "later" || focus?.state === "skipped") ? tag : undefined} tags={tags} />
          </span>
          {!canArrive && <span className={`${styles.lineAmount} ${section === "arrived" ? styles.amountArrived : ""}`}>{amount}</span>}
        </button>
        {/* With a button the figure sits above it, so the name keeps the width
            a phone has for it rather than being cut to «Ιδιαίτερα μαθήμ…». */}
        {canArrive && focus && (
          <span className={styles.lineAside}>
            <span className={styles.lineAmount}>{amount}</span>
            <ActionButton intent="confirm" size="sm" className={styles.arriveButton} onClick={() => onArrive(income, focus)} aria-label={t("incomes.list.arriveFor", { name: income.name })}>
              <FiCheck aria-hidden className="me-1" />
              {t("incomes.arrive")}
            </ActionButton>
          </span>
        )}
        <RowMenu
          label={t("incomes.actions.menu", { name: income.name })}
          className={styles.lineMenu}
          entries={lineMenu(income, t, props, { arrive: canArrive && focus ? () => onArrive(income, focus) : undefined, thisTime })}
        />
      </div>

      {asking && focus && (
        <div className={styles.ask} role="group" aria-label={t("incomes.ask.title", { name: income.name })}>
          <div className="fw-semibold mb-1">{t("incomes.ask.title", { name: income.name })}</div>
          <div className="mb-2">{t("incomes.ask.body", { date: lastReadingAt ? f.weekdayDate.format(lastReadingAt) : "" })}</div>
          <div className="d-flex flex-wrap gap-2">
            <ActionButton intent="confirm" size="sm" onClick={() => onBankAnswer(income, focus, true)}>
              {t("incomes.ask.yes")}
            </ActionButton>
            <ActionButton intent="cancel" size="sm" onClick={() => onBankAnswer(income, focus, false)}>
              {t("incomes.ask.notYet")}
            </ActionButton>
          </div>
        </div>
      )}

      {focus?.undated && section !== "arrived" && (
        <div className={styles.hint}>
          <button type="button" className={styles.linkButton} onClick={() => onSetDay(income)}>
            {t("incomes.list.setDay")}
          </button>
        </div>
      )}
    </div>
  );
}

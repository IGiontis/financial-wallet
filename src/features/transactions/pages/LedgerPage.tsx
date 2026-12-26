import { useMemo, useState } from "react";
import { Collapse } from "reactstrap";
import { useTranslation } from "react-i18next";
import { FiRepeat, FiTrendingDown, FiTrendingUp, FiChevronDown, FiChevronLeft, FiChevronRight } from "react-icons/fi";
import type { Transaction } from "../../../shared/types/IndexTypes";
import { PageShell } from "../../../shared/components/PageShell";
import { PageHeader } from "../../../shared/components/PageHeader";
import { SectionTabs } from "../../layout/SectionTabs";
import { Skeleton, SkeletonCard, SkeletonHeading, SkeletonRows } from "../../../shared/components/Skeletons";
import { PageWaiting } from "../../../shared/components/PageWaiting";
import { noAnswerYet, usePageLoad } from "../../../shared/hooks/usePageLoad";
import { SearchInput } from "../../../shared/components/SearchInput";
import { SelectField } from "../../../shared/components/SelectField";
import { useCurrencyConverter } from "../../../shared/hooks/useCurrencyConverter";
import { categoryLabel, findCategory } from "../../../shared/utils/categories";
import { useCategories, useTransactions } from "../hooks/useTransactions";
import { useAccountList } from "../../accounts/useMoneyAccounts";
import { accountOf, mainAccount } from "../../accounts/accountsUtils";
import { goalPaid } from "../../../shared/utils/moneyModel";
import { useLoadMore } from "../../../shared/hooks/useLoadMore";
import { useLocalStorage } from "../../../shared/hooks/useLocalStorage";
import TransactionViewModal from "../components/TransactionsViewModal";
import LedgerCategoryModal from "../components/LedgerCategoryModal";
import { categoryChoices, matchesSearch } from "../transactionFilter";
import { useSearchNames } from "../hooks/useSearchNames";
import { buildLedger, ledgerCourse, LEDGER_SIDES, type LedgerCategory, type LedgerCourse, type LedgerRow, type LedgerSide } from "../ledger";
import { Sparkline } from "../../../shared/components/Sparkline";
import segmented from "../../../shared/css/Segmented.module.css";
import styles from "./css/Ledger.module.css";
import { MoneyTile } from "../../../shared/components/MoneyTile";
import { dateFormat } from "../../../shared/utils/dates";
import { useToday } from "../../../shared/hooks/useToday";
import { StepSlide } from "../../../shared/motion/StepSlide";

type Span = "month" | "year";

/**
 * Rows drawn at a time; the next ones arrive as the end comes into view (see
 * `useLoadMore`). It was 250 at once, behind a button at the very bottom — on a
 * phone a long wall to scroll through before anything more could be asked for.
 */
const PAGE = 40;

/**
 * «Βιβλίο κινήσεων»: a month or a year of records, dense and read-only.
 *
 * Nothing here changes anything. It is for reading: what came in and went
 * out, by day, the time each was written down, the card it went through, and
 * the stretch's net as it stood after each one — so a month reads as it
 * happened, not only as where it ended. A tap opens the record, to look at.
 * Changing one is the list's job («Όλες οι συναλλαγές»).
 */
export function LedgerPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage ?? "en";
  const { format } = useCurrencyConverter();
  const transactionsQuery = useTransactions();
  const { data: transactions = [] } = transactionsQuery;
  // The skeleton for a few seconds at most, then the page — see `usePageLoad`.
  const load = usePageLoad(noAnswerYet(transactionsQuery));
  const isLoading = load === "loading";
  const { data: categories = [] } = useCategories();
  // One entry per name, over every category something was written in: «Άλλο»
  // as an income and «Άλλο» as an expense are one choice, both shown, and the
  // «Είδος» filter beside it is what splits money in from money out.
  // «Δουλειά», «Μεταφορά» and the other categories with no document are offered too, when used.
  const categoryNames = useMemo(() => categoryChoices(categories, transactions, { label: (name) => categoryLabel(name, t), onlyUsed: true }), [transactions, categories, t]);
  const searchNames = useSearchNames();
  const accounts = useAccountList();
  const main = mainAccount(accounts);

  const [span, setSpan] = useState<Span>("month");
  // The first day of the month or year picked; none is the one we are in, so it turns with the calendar.
  const [picked, setPicked] = useState<Date | null>(null);
  // One kind, or «Όλα» (owner, 2026-12-15: «single select»).
  const [kind, setKind] = useState<LedgerSide | "all">("all");
  const kinds = useMemo<readonly LedgerSide[]>(() => (kind === "all" ? LEDGER_SIDES : [kind]), [kind]);
  // «Πού πήγαν» / «Από πού ήρθαν» folded away or open, remembered on this device.
  const [outOpen, setOutOpen] = useLocalStorage("ledger-where-out-open", true);
  const [inOpen, setInOpen] = useLocalStorage("ledger-where-in-open", true);
  const [account, setAccount] = useState("");
  const [category, setCategory] = useState("");
  // The ids behind the name picked — one name can be an income and an expense category.
  const categoryIds = categoryNames.find((c) => c.value === category)?.ids;
  const [query, setQuery] = useState("");
  const [viewing, setViewing] = useState<Transaction | null>(null);
  // A line of «Πού πήγαν» / «Από πού ήρθαν» opened out, with the colour of its side.
  const [openedCategory, setOpenedCategory] = useState<{ entry: LedgerCategory; tone: string } | null>(null);

  // The app's one day (`useToday`): left open overnight, the page moves on to
  // the new day — and to the new month, when it was showing this one (R67).
  // Records are kept by whole days (`buildLedger` ends at the end of `to`).
  const now = useToday();
  const current = useMemo(() => (span === "year" ? new Date(now.getFullYear(), 0, 1) : new Date(now.getFullYear(), now.getMonth(), 1)), [span, now]);
  const { from, to } = useMemo(() => {
    const start = picked ?? current;
    if (span === "year") return { from: start, to: new Date(start.getFullYear(), 11, 31) };
    return { from: start, to: new Date(start.getFullYear(), start.getMonth() + 1, 0) };
  }, [span, picked, current]);

  const ledger = useMemo(
    () => buildLedger(transactions, { from, to, now, kinds, query, account: account || undefined, categories: categoryIds, accountOf: (tx) => accountOf(tx, accounts, main), matches: (tx, q) => matchesSearch(tx, q, tx.isGoalTransaction ? { id: "__goal__", name: "Goal" } : findCategory(categories, tx.categoryId), searchNames) }),
    [transactions, from, to, now, kinds, query, account, categoryIds, accounts, main, categories, searchNames],
  );

  // How each side built up over the stretch: a day at a time in a month, a month at a time in a year.
  const courses = useMemo(() => {
    const by = span === "year" ? "month" : "day";
    return { out: ledgerCourse(ledger.days, { from, to, now, by, side: "out" }), in: ledgerCourse(ledger.days, { from, to, now, by, side: "in" }) };
  }, [ledger.days, from, to, now, span]);

  // Every change of what is shown is a new list, read from its top.
  const { limit, hasMore, more, sentinel } = useLoadMore(ledger.count, PAGE, `${span}|${from.getTime()}|${kinds.join(",")}|${account}|${category}|${query}`);

  const periodLabel = useMemo(
    () => (span === "year" ? String(from.getFullYear()) : dateFormat("monthYear", lang).format(from)),
    [span, from, lang],
  );
  const dayFmt = dateFormat("weekdayDay", lang);
  // A category's records on one line each: the day without its weekday.
  const shortDayFmt = dateFormat("dayShort", lang);
  const timeFmt = dateFormat("time", lang);

  const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${format(Math.abs(n))}`;
  const tone = (n: number) => (n > 0 ? "var(--color-income-text)" : n < 0 ? "var(--color-expense-text)" : undefined);
  const categoryOf = (categoryId: string) => {
    const category = findCategory(categories, categoryId);
    return { icon: category?.icon ?? "•", name: category ? categoryLabel(category.name, t) : t("analytics.unknownCategory") };
  };
  const nameOf = (tx: Transaction) => (tx.isGoalTransaction ? { icon: "🎯", name: categoryLabel("Goal", t) } : categoryOf(tx.categoryId));
  const cardOf = (tx: Transaction) => accounts.find((a) => a.id === accountOf(tx, accounts, main))?.name;

  // A change of what is shown starts the list from the top again.
  const step = (n: number) => {
    const next = span === "year" ? new Date(from.getFullYear() + n, 0, 1) : new Date(from.getFullYear(), from.getMonth() + n, 1);
    setPicked(next.getTime() >= current.getTime() ? null : next);
  };

  // The rows drawn so far, day by day, cut at `limit`.
  const shownDays = useMemo(() => {
    let left = limit;
    const days = [];
    for (const day of ledger.days) {
      if (left <= 0) break;
      const rows = day.rows.slice(0, left);
      left -= rows.length;
      days.push({ ...day, rows });
    }
    return days;
  }, [ledger.days, limit]);

  const row = (r: LedgerRow) => {
    const { icon, name } = nameOf(r.tx);
    const card = cardOf(r.tx);
    const amount = r.sign * r.amount;
    return (
      <button key={r.tx.id} type="button" className={`${styles.row} ${r.counted ? "" : styles.rowMove}`} onClick={() => setViewing(r.tx)}>
        <span className={styles.time}>{r.recordedAt ? timeFmt.format(r.recordedAt) : "—"}</span>
        <span className={styles.icon} aria-hidden>
          {r.tx.transferId ? "🔁" : icon}
        </span>
        <span className={styles.what}>
          <span className={styles.desc}>{r.tx.description || name}</span>
          <span className={styles.meta}>
            {r.tx.transferId ? t("transactions.transfer.badge") : name}
            {goalPaid(r.tx) > 0 && <span className={styles.moveTag}>{t("transactions.fromGoal")}</span>}
            {card && <span className={styles.card}>{card}</span>}
            {!r.counted && <span className={styles.moveTag}>{t("ledger.notCounted")}</span>}
          </span>
        </span>
        <span className={styles.amounts}>
          <span className={styles.amount} style={{ color: r.counted ? tone(amount) : undefined }}>
            {signed(amount)}
          </span>
          <span className={styles.running} title={t("ledger.runningTitle")}>
            {signed(r.running)}
          </span>
        </span>
      </button>
    );
  };

  const categoryList = (id: string, title: string, list: typeof ledger.spending, total: number, course: LedgerCourse, color: string, tone: string, open: boolean, setOpen: (open: boolean) => void) =>
    list.length > 0 && (
      <section className={styles.catSection}>
        {/* The whole heading folds the list (the accordion pattern: a button
            inside the heading): the chevron opposite the title says which way
            it is, and the row is a tap target a thumb can find. */}
        <h2 className={styles.sideHeading}>
          <button type="button" className={styles.sideHead} aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
            <span className={styles.sideTitle}>{title}</span>
            {/* The line ends where the total beside it is: how it got there. */}
            <Sparkline className={styles.sideSpark} values={course.values} slots={course.slots} floor={0} area={false} dot tone={color} />
            <span className={styles.sideTotal}>{format(total)}</span>
            <FiChevronDown aria-hidden className={`${styles.sideChevron} ${open ? styles.sideChevronOpen : ""}`} />
          </button>
        </h2>
        <Collapse isOpen={open} id={id}>
          <div className={styles.sideList}>
            {list.slice(0, 8).map((c) => {
              const { icon, name } = categoryOf(c.categoryId);
              return (
                // A tap lists the records behind the line.
                <button key={c.categoryId} type="button" className={styles.cat} onClick={() => setOpenedCategory({ entry: c, tone })}>
                  <div className={styles.catHead}>
                    <span className={styles.catName}>
                      {icon} {name} <span className={styles.catCount}>· {c.count}</span>
                    </span>
                    <span className={styles.catAmount}>{format(c.amount)}</span>
                  </div>
                  <div className={styles.catTrack}>
                    <span style={{ width: `${Math.max(c.share * 100, 2)}%`, background: color }} />
                  </div>
                </button>
              );
            })}
          </div>
        </Collapse>
      </section>
    );

  return (
    <PageShell>
      <PageHeader title={t("ledger.title")} subtitle={t("ledger.subtitle")}>
        <SectionTabs section="transactions" />
      </PageHeader>

      {/* What stretch, and what of it. */}
      <div className={styles.controls}>
        <div className={styles.period}>
          <button type="button" className={styles.stepBtn} onClick={() => step(-1)} aria-label={t("common.prev")}>
            <FiChevronLeft aria-hidden />
          </button>
          <span className={styles.periodLabel}>
            <StepSlide inline at={(picked ?? current).getTime()}>
              {periodLabel}
            </StepSlide>
          </span>
          <button type="button" className={styles.stepBtn} onClick={() => step(1)} disabled={picked === null} aria-label={t("common.next")}>
            <FiChevronRight aria-hidden />
          </button>
        </div>
        <div className={`${segmented.group} ${styles.span}`} role="group" aria-label={t("ledger.span")}>
          {(["month", "year"] as const).map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={span === s}
              className={`${segmented.item} ${span === s ? segmented.active : ""}`}
              onClick={() => {
                setSpan(s);
                setPicked(null);
              }}
            >
              {t(`ledger.${s}`)}
            </button>
          ))}
        </div>
      </div>

      <div className={styles.filters}>
        <div className={`${segmented.group} ${styles.kinds}`} role="group" aria-label={t("ledger.kind")}>
          {(["all", ...LEDGER_SIDES] as const).map((k) => (
            <button key={k} type="button" aria-pressed={kind === k} className={`${segmented.item} ${kind === k ? segmented.active : ""}`} onClick={() => setKind(k)}>
              {t(`ledger.kind_${k}`)}
            </button>
          ))}
        </div>
        {accounts.length > 1 && (
          <SelectField inline label={t("ledger.card")} className={styles.cardSelect} options={[{ value: "", label: t("ledger.allCards") }, ...accounts.map((a) => ({ value: a.id, label: a.name }))]} value={account} onChange={setAccount} />
        )}
        {/* Only categories something was ever written in: an unused one would offer a page of nothing. */}
        <SelectField
          inline
          label={t("ledger.category")}
          className={styles.cardSelect}
          options={[{ value: "", label: t("ledger.allCategories") }, ...categoryNames.map((c) => ({ value: c.value, label: categoryLabel(c.name, t), icon: c.icon, keywords: [c.name] }))]}
          value={category}
          onChange={setCategory}
        />
        <div className={styles.search}>
          <SearchInput value={query} onChange={setQuery} placeholder={t("transactions.searchShort")} />
        </div>
      </div>

      {/* The stretch in four figures. */}
      {isLoading ? (
        // The four figures in their own grid, as bars — the strip's columns, not a generic row (R52).
        <div className={styles.sums} aria-busy>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className={styles.sum}>
              <Skeleton height={11} width="55%" />
              <Skeleton height={20} width="75%" style={{ marginTop: 4 }} />
            </div>
          ))}
        </div>
      ) : load === "waiting" ? null : (
      <div className={styles.sums}>
        <MoneyTile label={t("ledger.in")} value={format(ledger.in)} tone="income" icon={FiTrendingUp} />
        <MoneyTile label={t("ledger.out")} value={format(ledger.out)} sub={ledger.fromGoals > 0 ? t("transactions.goalsPaidOf", { amount: format(ledger.fromGoals) }) : undefined} tone="expense" icon={FiTrendingDown} />
        <MoneyTile label={t("ledger.net")} value={signed(ledger.net)} tone={ledger.net > 0 ? "income" : ledger.net < 0 ? "expense" : undefined} icon={FiRepeat} />
        <MoneyTile label={t("ledger.perDay")} value={format(ledger.perDay)} sub={t("ledger.count", { count: ledger.count })} />
      </div>
      )}

      <StepSlide at={(picked ?? current).getTime()} className={styles.body}>
        <div className={styles.list}>
          {isLoading ? (
            <>
              {[0, 1, 2].map((i) => (
                <SkeletonCard key={i} className="mb-3">
                  <SkeletonRows count={3} />
                </SkeletonCard>
              ))}
            </>
          ) : load === "waiting" ? (
            <PageWaiting />
          ) : ledger.count === 0 ? (
            <p className={styles.empty}>{t("ledger.empty")}</p>
          ) : (
            <>
              <div className={styles.legend}>
                <span>{t("ledger.legendTime")}</span>
                <span>{t("ledger.legendRunning")}</span>
              </div>
              {shownDays.map((day) => (
                <section key={day.key} className={styles.day}>
                  <header className={styles.dayHead}>
                    <span className={styles.dayName}>{dayFmt.format(day.date)}</span>
                    <span className={styles.dayTotals}>
                      {day.in > 0 && <span style={{ color: "var(--color-income-text)" }}>+{format(day.in)}</span>}
                      {day.out > 0 && <span style={{ color: "var(--color-expense-text)" }}>−{format(day.out)}</span>}
                    </span>
                  </header>
                  {day.rows.map(row)}
                </section>
              ))}
              {hasMore && (
                <>
                  {/* Watched: in view, the next rows are drawn. The button is for
                      a browser without the observer, and for whoever wants to ask. */}
                  <div ref={sentinel} aria-hidden />
                  <button type="button" className={`btn btn-outline-secondary btn-sm w-100 mt-2`} onClick={more}>
                    {t("ledger.more", { count: ledger.count - limit })}
                  </button>
                </>
              )}
            </>
          )}
        </div>

        <aside className={styles.side} data-tour="ledger-categories">
          {/* Loading: the two «where it went / came from» sections as bars, so they do not drop in
              later and push the list down on a phone, where they sit above it (R52). */}
          {isLoading &&
            [0, 1].map((i) => (
              <SkeletonCard key={i} className="mb-3">
                <SkeletonHeading sub={false} />
                <SkeletonRows count={3} icon={false} />
              </SkeletonCard>
            ))}
          {!isLoading && categoryList("ledger-where-out", t("ledger.whereOut"), ledger.spending, ledger.out, courses.out, "var(--color-expense)", "var(--color-expense-text)", outOpen, setOutOpen)}
          {!isLoading && categoryList("ledger-where-in", t("ledger.whereIn"), ledger.earning, ledger.in, courses.in, "var(--color-income)", "var(--color-income-text)", inOpen, setInOpen)}
        </aside>
      </StepSlide>

      {openedCategory && (
        <LedgerCategoryModal
          {...categoryOf(openedCategory.entry.categoryId)}
          entry={openedCategory.entry}
          period={periodLabel}
          tone={openedCategory.tone}
          formatCurrency={format}
          dayFmt={shortDayFmt}
          cardOf={cardOf}
          onOpen={setViewing}
          onClose={() => setOpenedCategory(null)}
        />
      )}

      {/* To look at only: no Edit, no Delete. Over the category's list, when opened from it. */}
      {viewing && <TransactionViewModal transaction={viewing} records={transactions} categories={categories} formatCurrency={format} onClose={() => setViewing(null)} />}
    </PageShell>
  );
}

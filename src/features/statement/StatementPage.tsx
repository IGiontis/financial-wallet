import { Fragment, useEffect, useMemo, useState } from "react";
import { Alert } from "reactstrap";
import { ActionButton } from "../../shared/buttons";
import { Navigate, useLocation, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { FiBriefcase, FiDownload, FiPrinter, FiShoppingBag, FiUser } from "react-icons/fi";

import { useCategories, useTransactions } from "../transactions/hooks/useTransactions";
import { SkeletonHeading, SkeletonRows } from "../../shared/components/Skeletons";
import { PageWaiting } from "../../shared/components/PageWaiting";
import { noAnswerYet, usePageLoad } from "../../shared/hooks/usePageLoad";
import { useCurrencyConverter } from "../../shared/hooks/useCurrencyConverter";
import { categoryLabel } from "../../shared/utils/categories";
import { formatMonthName, dateFormat } from "../../shared/utils/dates";
import { buildStatement, monthsRange, periodFromParams, periodParams, yearsWithRecords, type StatementLine, type StatementPeriod } from "./statementUtils";
import { MonthRangePicker } from "./MonthRangePicker";
import { buildBusinessStatement, yearsWithClosings, type BusinessStatementLine } from "./businessStatement";
import { useBusinessEntries, useBusinesses } from "../business/useBusiness";
import { useBusinessFilter } from "../business/useBusinessFilter";
import { businessOf } from "../business/businessFormat";
import { BUSINESSES_KEY } from "../business/businessKeys";
import { GoalPickMenu } from "../budget/components/GoalPickMenu";
import { PageTabs } from "../../shared/components/PageTabs";
import { useAccessState } from "../../shared/hooks/useHasAccess";
import { useWorkspaceMissing } from "../../shared/hooks/useWorkspaceSetting";
import { PageShell } from "../../shared/components/PageShell";
import { PageHeader } from "../../shared/components/PageHeader";
import { useToday } from "../../shared/hooks/useToday";
import { settingsTabPath } from "../settings/settingsTabs";
import styles from "./css/Statement.module.css";
import { findCategory } from "../../shared/utils/categories";
import type { PdfStatement, PdfTable } from "./statementPdf";

/**
 * A phone, or the app installed on one: where printing fails — an installed
 * app on iOS ignores `window.print()` outright — and a PDF file is offered
 * instead (see `statementPdf`). A computer keeps the print dialogue, which
 * makes a better PDF (real text), and gets the file as a second choice.
 */
const prefersPdfFile = () =>
  typeof window !== "undefined" &&
  (!!window.matchMedia?.("(pointer: coarse)").matches || !!window.matchMedia?.("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);

/**
 * Paper is light whatever the screen is: for as long as the print dialogue is
 * open, the page is in the light mode, so the printed sheet reads the light
 * mode's roles. The mode on screen comes back the moment it closes.
 */
function usePrintInLight() {
  useEffect(() => {
    const root = document.documentElement;
    let before: string | null | undefined;
    const toLight = () => {
      before = root.getAttribute("data-bs-theme");
      root.setAttribute("data-bs-theme", "light");
    };
    const back = () => {
      if (before === undefined) return;
      if (before === null) root.removeAttribute("data-bs-theme");
      else root.setAttribute("data-bs-theme", before);
      before = undefined;
    };
    window.addEventListener("beforeprint", toLight);
    window.addEventListener("afterprint", back);
    return () => {
      window.removeEventListener("beforeprint", toLight);
      window.removeEventListener("afterprint", back);
      back();
    };
  }, []);
}

type PdfState = { phase: "idle" } | { phase: "making" } | { phase: "ready"; blob: Blob } | { phase: "failed" };

/**
 * A period's figures, laid out to be printed — a page of its own (R17, owner,
 * 2026-11-24: the full-screen dialog was «too big and ugly»), reached from
 * Settings › Data, whose tab «‹ Πίσω» goes back to. The period is a run of
 * months inside one year (owner's «Α», 2026-12-08), kept in the address as
 * months only: `/statement?from=2026-01&to=2026-04`.
 *
 * There is no PDF library behind this. The browser's own print dialogue offers
 * "Save as PDF" on every platform the app runs on, and it renders Greek with
 * the fonts already on the machine — where generating the file in JavaScript
 * would mean shipping a Greek typeface of a few hundred kilobytes to do worse.
 * What that leaves to do is the part that actually matters: making the printed
 * page a document rather than a photograph of a screen.
 */
export function StatementPage({ kind = "personal" }: { kind?: "personal" | "business" }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage ?? "en";
  const { format: formatCurrency } = useCurrencyConverter();
  const isBusiness = kind === "business";
  // The «Δουλειά» tab is there only for an account that has the page switched on
  // (owner's «Α», 2026-12-11); its address, asked for with it off, goes to «Προσωπικά».
  const businessAccess = useAccessState("business");
  const { search } = useLocation();

  // Without a loading gate this dialog printed a complete, well-formed statement
  // with nothing in it — and a statement that says "no records" is a claim, not
  // a placeholder. Whoever read it in that second read a wrong document. Gated
  // on the records having come (a failed read too — `isLoading` was not), the
  // skeleton for a few seconds, then a quiet line (`usePageLoad`); nothing to
  // print or save until then. The business side waits for its closings and
  // for the businesses that name their lines.
  const transactionsQuery = useTransactions();
  const { data: transactions = [] } = transactionsQuery;
  const entriesQuery = useBusinessEntries();
  const entries = useMemo(() => entriesQuery.data ?? [], [entriesQuery.data]);
  const [businesses] = useBusinesses();
  const businessesMissing = useWorkspaceMissing(BUSINESSES_KEY);
  const load = usePageLoad(isBusiness ? businessAccess === "unknown" || (businessAccess === "on" && (noAnswerYet(entriesQuery) || businessesMissing)) : noAnswerYet(transactionsQuery));
  const isLoading = load !== "ready";
  const { data: categories = [] } = useCategories();
  const [businessId, setBusinessId] = useBusinessFilter(businesses);
  const chosen = businessOf(businesses, businessId);

  // The app's one day (`useToday`): left open overnight, this year, the months
  // that can be picked and the printed date move on with it (R67).
  const now = useToday();
  const years = useMemo(() => (isBusiness ? yearsWithClosings(entries, now) : yearsWithRecords(transactions, now)), [isBusiness, entries, transactions, now]);
  // The period the address asks for; without one, this year whole (or the
  // newest year with records, before any this year).
  const [params, setParams] = useSearchParams();
  const fallbackYear = years.includes(now.getFullYear()) || years.length === 0 ? now.getFullYear() : years[0];
  const period: StatementPeriod = periodFromParams(params) ?? { year: fallbackYear, from: 0, to: 11 };
  const { year, from: fromMonth, to: toMonth } = period;
  // Only the months change: whatever else the address holds (the business) stays.
  const setPeriod = (next: StatementPeriod) =>
    setParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        for (const [key, value] of Object.entries(periodParams(next))) p.set(key, value);
        return p;
      },
      { replace: true },
    );
  const whole = fromMonth === 0 && toMonth === 11;

  // The print rules key off this rather than off a selector guess, so nothing
  // else in the app is affected by having been printed near this dialog.
  useEffect(() => {
    document.body.classList.add("statement-open");
    return () => document.body.classList.remove("statement-open");
  }, []);
  usePrintInLight();
  const [pdfFirst] = useState(prefersPdfFile);
  const [pdf, setPdf] = useState<PdfState>({ phase: "idle" });

  const nameFor = useMemo(() => {
    const byId = new Map(categories.map((c) => [c.id, c]));
    return (categoryId: string) => {
      const category = byId.get(categoryId) ?? findCategory([], categoryId);
      return category ? { label: categoryLabel(category.name, t), icon: category.icon ?? "🧾" } : { label: t("analytics.unknownCategory"), icon: "🧾" };
    };
  }, [categories, t]);

  const range = useMemo(() => monthsRange(year, fromMonth, toMonth), [year, fromMonth, toMonth]);
  const statement = useMemo(() => buildStatement(transactions, range.from, range.to, nameFor), [transactions, range, nameFor]);
  const ledger = useMemo(
    () => buildBusinessStatement(entries, businesses, range.from, range.to, businessId, { unknownLine: t("statement.unknownLine"), unnamed: t("statement.unnamedExpense"), unknownBusiness: t("business.unknownBusiness") }),
    [entries, businesses, range, businessId, t],
  );

  // Named on their own in the picker and before the year in the title, so the
  // stand-alone form: "Μάρτιος 2026", never "Μαρτίου 2026".
  const monthNames = useMemo(() => Array.from({ length: 12 }, (_, i) => formatMonthName(new Date(2026, i, 1), lang)), [lang]);

  const shortMonth = dateFormat("monthShort", lang);
  const generatedAt = useMemo(() => dateFormat("dayLongYear", lang).format(now), [lang, now]);
  const periodLabel = whole ? String(year) : fromMonth === toMonth ? `${monthNames[fromMonth]} ${year}` : `${shortMonth.format(new Date(year, fromMonth, 1))} – ${shortMonth.format(new Date(year, toMonth, 1))} ${year}`;
  const heading = isBusiness ? `${t("statement.businessTitle")} — ${chosen ? `${chosen.name} · ` : businesses.length > 1 ? `${t("business.allBusinesses")} · ` : ""}${periodLabel}` : `${t("statement.title")} — ${periodLabel}`;

  const percent = useMemo(() => new Intl.NumberFormat(lang, { style: "percent", maximumFractionDigits: 0 }), [lang]);
  const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${formatCurrency(Math.abs(n))}`;
  const netTone = (n: number) => (n < 0 ? ("expense" as const) : ("income" as const));

  // ── The file ──
  const monthTag = (m: number) => `${year}-${String(m + 1).padStart(2, "0")}`;
  const fileName = `MyFiWallet-${isBusiness ? "business-" : ""}${whole ? year : fromMonth === toMonth ? monthTag(fromMonth) : `${monthTag(fromMonth)}_${monthTag(toMonth)}`}.pdf`;

  /** The personal statement, as the words both the sheet and the file draw. */
  const personalModel = (): PdfStatement => {
    const lineTable = (title: string, lines: StatementLine[], total: number, tone: "income" | "expense"): PdfTable => ({
      title,
      columns: [t("common.category"), t("statement.entries"), t("common.amount"), t("statement.share")],
      rows: [
        ...lines.map((line) => ({ cells: [{ text: `${line.icon} ${line.label}` }, { text: String(line.count) }, { text: formatCurrency(line.amount), tone }, { text: percent.format(line.share) }] })),
        { total: true, cells: [{ text: t("common.total") }, { text: String(lines.reduce((n, l) => n + l.count, 0)) }, { text: formatCurrency(total), tone }, { text: "" }] },
      ],
    });
    const tables: PdfTable[] = [];
    if (statement.expenseLines.length) tables.push(lineTable(t("statement.expensesByCategory"), statement.expenseLines, statement.expenses, "expense"));
    if (statement.incomeLines.length) tables.push(lineTable(t("statement.incomeByCategory"), statement.incomeLines, statement.income, "income"));
    // One row is the period itself restated, which the summary above already
    // says — so the month table only earns its place with more than one month.
    const goals = statement.fromGoals > 0;
    if (statement.months.length > 1) {
      tables.push({
        title: t("statement.byMonth"),
        columns: [t("statement.month"), t("transactions.income"), t("transactions.expense"), ...(goals ? [t("overview.fromGoals")] : []), t("statement.net")],
        rows: [
          ...statement.months.map((m) => ({ cells: [{ text: shortMonth.format(m.start) }, { text: formatCurrency(m.income) }, { text: formatCurrency(m.expenses) }, ...(goals ? [{ text: formatCurrency(m.fromGoals) }] : []), { text: signed(m.net), tone: netTone(m.net) }] })),
          { total: true, cells: [{ text: t("common.total") }, { text: formatCurrency(statement.income) }, { text: formatCurrency(statement.expenses) }, ...(goals ? [{ text: formatCurrency(statement.fromGoals) }] : []), { text: signed(statement.net), tone: netTone(statement.net) }] },
        ],
      });
    }
    return {
      brand: "MyFiWallet",
      heading,
      generated: t("statement.generated", { date: generatedAt }),
      summary: [
        { label: t("transactions.income"), value: { text: formatCurrency(statement.income), tone: "income" } },
        { label: t("transactions.expense"), value: { text: formatCurrency(statement.expenses), tone: "expense" } },
        ...(goals ? [{ label: t("overview.fromGoals"), value: { text: formatCurrency(statement.fromGoals) } }] : []),
        { label: t("statement.net"), value: { text: signed(statement.net), tone: netTone(statement.net) } },
      ],
      tables,
      empty: statement.count === 0 ? t("statement.empty") : undefined,
      pageLabel: (page, total) => t("statement.pageOf", { page, total }),
    };
  };

  /** The business statement (owner's «Α», 2026-12-11): turnover, expenses, profit; by line; by month. */
  const businessModel = (): PdfStatement => {
    const lineTable = (title: string, lines: BusinessStatementLine[], total: number, tone: "income" | "expense"): PdfTable => ({
      title,
      columns: [t("statement.line"), t("statement.closings"), t("common.amount"), t("statement.share")],
      rows: [
        ...lines.map((line) => ({ cells: [{ text: line.business ? `${line.label} · ${line.business}` : line.label }, { text: String(line.count) }, { text: formatCurrency(line.amount), tone }, { text: percent.format(line.share) }] })),
        { total: true, cells: [{ text: t("common.total") }, { text: "" }, { text: formatCurrency(total), tone }, { text: "" }] },
      ],
    });
    const tables: PdfTable[] = [];
    if (ledger.incomeLines.length) tables.push(lineTable(t("statement.incomeByLine"), ledger.incomeLines, ledger.turnover, "income"));
    if (ledger.expenseLines.length) tables.push(lineTable(t("statement.expensesByLine"), ledger.expenseLines, ledger.expenses, "expense"));
    if (ledger.months.length > 1) {
      tables.push({
        title: t("statement.byMonth"),
        columns: [t("statement.month"), t("business.turnover"), t("business.expenses"), t("business.profit")],
        rows: [
          ...ledger.months.map((m) => ({ cells: [{ text: shortMonth.format(m.start) }, { text: formatCurrency(m.turnover) }, { text: formatCurrency(m.expenses) }, { text: signed(m.profit), tone: netTone(m.profit) }] })),
          { total: true, cells: [{ text: t("common.total") }, { text: formatCurrency(ledger.turnover) }, { text: formatCurrency(ledger.expenses) }, { text: signed(ledger.profit), tone: netTone(ledger.profit) }] },
        ],
      });
    }
    return {
      brand: "MyFiWallet",
      heading,
      generated: t("statement.generated", { date: generatedAt }),
      summary: [
        { label: t("business.turnover"), value: { text: formatCurrency(ledger.turnover), tone: "income" } },
        { label: t("business.expenses"), value: { text: formatCurrency(ledger.expenses), tone: "expense" } },
        { label: ledger.profit < 0 ? t("business.loss") : t("business.profit"), value: { text: signed(ledger.profit), tone: netTone(ledger.profit) } },
        { label: t("statement.days"), value: { text: String(ledger.days) } },
      ],
      tables,
      empty: ledger.days === 0 ? t("statement.businessEmpty") : undefined,
      pageLabel: (page, total) => t("statement.pageOf", { page, total }),
    };
  };

  const model = isBusiness ? businessModel() : personalModel();

  /** Hands a made file over; a share sheet that wants a fresh tap gets a button for it. */
  const hand = async (blob: Blob) => {
    const { deliverPdf } = await import("./statementPdf");
    try {
      await deliverPdf(blob, fileName, heading);
      setPdf({ phase: "idle" });
    } catch {
      setPdf({ phase: "ready", blob });
    }
  };

  const makePdf = async () => {
    setPdf({ phase: "making" });
    try {
      const { buildStatementPdf } = await import("./statementPdf");
      const blob = await buildStatementPdf(model);
      await hand(blob);
    } catch {
      setPdf({ phase: "failed" });
    }
  };

  // A changed period, side or business makes a made file stale.
  useEffect(() => setPdf({ phase: "idle" }), [year, fromMonth, toMonth, kind, businessId]);

  if (isBusiness && businessAccess === "off") return <Navigate to={`/statement${search}`} replace />;

  const toneClass = (tone?: "income" | "expense") => (tone === "income" ? styles.income : tone === "expense" ? styles.expense : "");
  // The tabs keep the period; the business is the business side's alone.
  const periodSearch = `?${new URLSearchParams(periodParams(period)).toString()}`;

  return (
    <PageShell>
      <div className={styles.noPrint}>
        <PageHeader title={t("statement.pageTitle")} subtitle={t("statement.sectionSubtitle")} backTo={settingsTabPath("data")}>
          {businessAccess === "on" && (
            <PageTabs
              label={t("statement.pageTitle")}
              links={[
                { to: `/statement${periodSearch}`, label: t("statement.tabPersonal"), icon: FiUser },
                { to: `/statement/business${periodSearch}`, label: t("statement.tabBusiness"), icon: FiShoppingBag },
              ]}
            />
          )}
        </PageHeader>
      </div>
      <div>
        {/* Controls are marked rather than merely styled: `.noPrint` is what the
            print rules look for, so a control added later is one class away
            from being handled correctly. */}
        <div className={`${styles.noPrint} d-flex flex-wrap align-items-end gap-2 mb-4`}>
          <MonthRangePicker period={period} years={years} now={now} onChange={setPeriod} />

          <div className="ms-auto d-flex flex-wrap align-items-center gap-2">
            {/* One business or all of them — only once there is a choice to make, as on «Δουλειά». */}
            {isBusiness && businesses.length > 1 && (
              <GoalPickMenu
                label={t("business.pickerLabel")}
                value={businessId ?? ALL_BUSINESSES}
                options={[{ id: ALL_BUSINESSES, label: t("business.allBusinesses") }, ...businesses.map((b) => ({ id: b.id, label: b.name }))]}
                onChange={(id) => setBusinessId(id === ALL_BUSINESSES ? undefined : id)}
                icon={FiBriefcase}
              />
            )}
            {/* On a phone the file is the way; on a computer, the print
                dialogue first (real text), the file beside it. */}
            {!pdfFirst && (
              <ActionButton intent="confirm" size="sm" onClick={() => window.print()} disabled={isLoading}>
                <FiPrinter size={15} className="me-1" aria-hidden />
                {t("statement.print")}
              </ActionButton>
            )}
            {pdf.phase === "ready" ? (
              <ActionButton intent="save" size="sm" onClick={() => void hand(pdf.blob)}>
                <FiDownload size={15} className="me-1" aria-hidden />
                {t("statement.savePdf")}
              </ActionButton>
            ) : (
              <ActionButton intent={pdfFirst ? "confirm" : "accent"} size="sm" onClick={() => void makePdf()} disabled={isLoading || pdf.phase === "making"}>
                <FiDownload size={15} className="me-1" aria-hidden />
                {pdf.phase === "making" ? t("statement.makingPdf") : t("statement.pdf")}
              </ActionButton>
            )}
          </div>
        </div>
        {pdf.phase === "failed" && (
          <Alert color="danger" className={`${styles.noPrint} small py-2`} toggle={() => setPdf({ phase: "idle" })}>
            {t("statement.pdfFailed")}
          </Alert>
        )}

        <div className={styles.sheet}>
          <header className={styles.head}>
            <div>
              <p className={styles.brand}>MyFiWallet</p>
              <p className={styles.period}>{heading}</p>
            </div>
            <div className={styles.generated}>{model.generated}</div>
          </header>

          {load === "waiting" ? (
            <PageWaiting />
          ) : isLoading ? (
            <div className="py-2">
              <SkeletonHeading width="30%" sub={false} />
              <SkeletonRows count={5} icon={false} />
              <div className="mt-4">
                <SkeletonHeading width="30%" sub={false} />
                <SkeletonRows count={5} icon={false} />
              </div>
            </div>
          ) : model.empty ? (
            <p className={`${styles.emptyNote} mt-3`}>{model.empty}</p>
          ) : (
            <>
              {/* The sheet draws the same model as the file, so the two can never say different things. */}
              <div className={styles.summary}>
                {model.summary.map((item) => (
                  <div key={item.label} className={styles.figure}>
                    <div className={styles.figureLabel}>{item.label}</div>
                    <div className={`${styles.figureValue} ${toneClass(item.value.tone)}`}>{item.value.text}</div>
                  </div>
                ))}
              </div>

              {model.tables.map((table) => (
                <Fragment key={table.title}>
                  <h3 className={styles.sectionTitle}>{table.title}</h3>
                  <table className={styles.table}>
                    <thead>
                      <tr>
                        {table.columns.map((column, i) => (
                          <th key={column} className={i > 0 ? styles.num : undefined}>
                            {column}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {table.rows.map((row, r) => (
                        <tr key={r} className={row.total ? styles.totalRow : undefined}>
                          {row.cells.map((cell, i) => (
                            <td key={i} className={`${i > 0 ? styles.num : ""} ${toneClass(cell.tone)}`}>
                              {cell.text}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Fragment>
              ))}
            </>
          )}
        </div>
      </div>
    </PageShell>
  );
}

/** The «all businesses» choice of the picker — no business has this id. */
const ALL_BUSINESSES = "__all__";

export default StatementPage;

import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { FiCheckCircle, FiClock } from "react-icons/fi";
import { PageShell } from "../../shared/components/PageShell";
import { PageHeader } from "../../shared/components/PageHeader";
import { PageTabs } from "../../shared/components/PageTabs";
import { PageWaiting } from "../../shared/components/PageWaiting";
import { DensitySwitch } from "../../shared/components/DensitySwitch";
import { Skeleton, SkeletonTabs } from "../../shared/components/Skeletons";
import { useSavedFlash } from "../../shared/feedback/saveFeedback";
import { useCurrencyConverter } from "../../shared/hooks/useCurrencyConverter";
import { useDensity } from "../../shared/hooks/useDensity";
import { usePageAdd } from "../../shared/hooks/usePageAdd";
import { noAnswerYet, usePageLoad } from "../../shared/hooks/usePageLoad";
import { usePageTab } from "../../shared/hooks/usePageTab";
import { pageTabIds } from "../../shared/utils/pageTabIds";
import { useDebts } from "./useDebts";
import { debtsByPerson, personProgress } from "./debtsUtils";
import { personKey, personPath } from "./debtSides";
import { DebtCard, ProgressPanel } from "./DebtCard";
import { DebtActionsSheet } from "./DebtActionsSheet";
import AddDebtModal from "./AddDebtModal";
import RepaymentWizard from "./RepaymentWizard";
import styles from "./css/DebtsPage.module.css";
import type { DebtPerson, DebtWithStatus } from "../../shared/types/IndexTypes";

const TABS = ["open", "settled"] as const;
const TABS_BASE = "debt-person";

/** The page's one dialog at a time: a repayment, «Ενέργειες» (its forms steps inside it), or a new loan. */
type Sheet = { kind: "repay"; debtId: string; amount: number } | { kind: "actions"; debtId: string } | { kind: "add" } | null;

/**
 * One person — or one bank loan — on a page of its own (owner, 2026-11-17:
 * «he gets lost inside» the old sheet). `/debts/person/:key` is everything
 * with a person (`key` = the name's compare key, `textKey`); `/debts/loan/:id`
 * one bank loan.
 *
 * «Χρέη › Δέσποινα» with the way back, the «+» for another loan with them, then
 * «Ενεργά · Εξοφλημένα» (`?tab=`) — a loan's page has no tabs, it is one debt —
 * and the shared «Απλό · Κανονικό · Αναλυτικό» (remembered on the device).
 * Each debt is a `DebtCard` with «+ Επιστροφή» / «Ήρθε» and «Ενέργειες»; the
 * page opens one dialog at a time and nothing on top of it.
 *
 * No read of its own: the debts list the device already holds (`useDebts`).
 */
export function DebtPersonPage() {
  const { t } = useTranslation();
  const { key, id } = useParams();
  const debtsQuery = useDebts();
  const { data: debts = [] } = debtsQuery;
  const load = usePageLoad(noAnswerYet(debtsQuery));
  const people = useMemo(() => debtsByPerson(debts), [debts]);
  const loan = id ? debts.find((d) => d.id === id) : undefined;
  const person = id ? (loan ? people.find((p) => p.debts.some((d) => d.id === loan.id)) : undefined) : people.find((p) => personKey(p.person) === key);

  // Loading: the page's own header — «Χρέη ›», the way back, its two tabs for a person (not
  // for one loan) — then the density bar and the cards, as bars (R52).
  if (load === "loading") {
    return (
      <PageShell>
        <PageHeader
          title={
            <>
              <Link to="/debts" className={styles.crumb}>
                {t("debts.crumb")}
              </Link>
              <span aria-hidden> › </span>
              <Skeleton width={120} />
            </>
          }
          subtitle={<Skeleton width={180} />}
          backTo="/debts"
        >
          {!id && <SkeletonTabs />}
        </PageHeader>
        <div className={styles.panel} aria-busy>
          <Skeleton height={34} width={240} className="mb-3" style={{ borderRadius: "var(--border-radius-md)" }} />
          {[0, 1].map((i) => (
            <div key={i} className={`${styles.card} p-3 p-lg-4 mb-3`}>
              <Skeleton height={16} width="45%" />
              <Skeleton height={26} width="35%" style={{ marginTop: 8 }} />
              <Skeleton height={8} style={{ marginTop: 12 }} />
              <Skeleton height={12} width="60%" style={{ marginTop: 10 }} />
            </div>
          ))}
        </div>
      </PageShell>
    );
  }
  if (load === "waiting") {
    return (
      <PageShell>
        <PageHeader title={t("debts.title")} backTo="/debts" />
        <PageWaiting />
      </PageShell>
    );
  }
  // A key that matches none of this user's debts — another account's link, or
  // someone with nothing left: said plainly, with the way back. Never an error.
  if (!person || (id && !loan)) {
    return (
      <PageShell>
        <PageHeader title={t("debts.title")} backTo="/debts" />
        <div className={`${styles.card} p-3 p-lg-4`}>
          <p className={styles.sideEmpty}>{t("debts.personNotFound")}</p>
          <Link to="/debts" className="d-inline-block mt-2 fw-semibold">
            {t("debts.personNotFoundBack")}
          </Link>
        </div>
      </PageShell>
    );
  }
  return <PersonDebts key={id ?? person.person} person={person} loan={loan} knownPeople={people.map((p) => p.person)} />;
}

/** The page itself, once it is known whose it is. */
function PersonDebts({ person, loan, knownPeople }: { person: DebtPerson; loan?: DebtWithStatus; knownPeople: string[] }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage ?? "en";
  const navigate = useNavigate();
  const { format: formatCurrency } = useCurrencyConverter();
  const [tab, setTab] = usePageTab(TABS, "open", "debts:person:tab");
  const [density, setDensity] = useDensity("debts-person");
  const [sheet, setSheet] = useState<Sheet>(null);
  usePageAdd(t("debts.newLoanShort"), () => setSheet({ kind: "add" }));
  const id = loan?.id;
  // The debts this page is about: the loan alone, or all of the person's.
  const scope = useMemo(() => (loan ? [loan] : person.debts), [loan, person]);
  const flash = useSavedFlash("debts", useMemo(() => scope.map((d) => d.id), [scope]));
  const open = scope.filter((d) => !d.isSettled);
  const settled = scope.filter((d) => d.isSettled);

  const title = loan ? `${person.person} · ${loan.label || t(loan.direction === "owed_by_me" ? "debts.iBorrowed" : "debts.iLent")}` : person.person;
  const owedByMe = id ? (loan && !loan.isSettled && loan.direction === "owed_by_me" ? loan.remaining : 0) : person.owedByMe;
  const owedToMe = id ? (loan && !loan.isSettled && loan.direction === "owed_to_me" ? loan.remaining : 0) : person.owedToMe;
  const subtitle =
    owedByMe > 0 && owedToMe > 0
      ? t("debts.bothWays", { out: formatCurrency(owedByMe), in: formatCurrency(owedToMe) })
      : owedByMe > 0
        ? t("debts.youOweAmount", { amount: formatCurrency(owedByMe) })
        : owedToMe > 0
          ? t("debts.owesYouAmount", { amount: formatCurrency(owedToMe) })
          : t("debts.settledUp");
  const shown = id ? scope : tab === "open" ? open : settled;
  const sheetDebt = sheet && sheet.kind !== "add" ? scope.find((d) => d.id === sheet.debtId) : undefined;

  const list = (
    <>
      <div className={styles.personBar}>
        <DensitySwitch value={density} onChange={setDensity} />
      </div>
      {/* «Αναλυτικό» with several: the totals with them first, each direction on its own. */}
      {density === "detailed" && shown.length > 1 && (
        <div className={styles.personTotal}>
          {personProgress(shown).map((total) => (
            <ProgressPanel
              key={total.direction}
              progress={total.progress}
              borrowed={total.direction === "owed_by_me"}
              formatCurrency={formatCurrency}
              title={t(total.direction === "owed_by_me" ? "debts.totalBorrowed" : "debts.totalLent", { count: total.count })}
            />
          ))}
        </div>
      )}
      {shown.length === 0 ? (
        <div className={`${styles.card} p-3 p-lg-4`}>
          <p className={styles.sideEmpty}>{t(tab === "open" ? "debts.personNoOpen" : "debts.personNoSettled", { name: person.person })}</p>
        </div>
      ) : (
        <div className={styles.debtCards}>
          {shown.map((d) => (
            <DebtCard
              key={d.id}
              debt={d}
              density={density}
              formatCurrency={formatCurrency}
              locale={lang}
              className={flash(d.id)}
              onRecord={(amount) => setSheet({ kind: "repay", debtId: d.id, amount })}
              onActions={() => setSheet({ kind: "actions", debtId: d.id })}
            />
          ))}
        </div>
      )}
    </>
  );

  const ids = pageTabIds(TABS_BASE, tab);
  return (
    <PageShell>
      {/* «Χρέη › Δέσποινα» in the shared header card, with the way back and —
          a person's page, not a single loan's — its two tabs inside it. */}
      <PageHeader
        title={
          <>
            <Link to="/debts" className={styles.crumb}>
              {t("debts.crumb")}
            </Link>
            <span aria-hidden> › </span>
            {title}
          </>
        }
        subtitle={subtitle}
        addLabel={t("debts.newLoanShort")}
        onAdd={() => setSheet({ kind: "add" })}
        backTo="/debts"
      >
        {!id && (
          <PageTabs
            base={TABS_BASE}
            label={person.person}
            tabs={[
              { id: "open", label: t("debts.personOpen", { count: open.length }), icon: FiClock },
              { id: "settled", label: t("debts.personSettled", { count: settled.length }), icon: FiCheckCircle },
            ]}
            value={tab}
            onChange={setTab}
          />
        )}
      </PageHeader>

      {id ? (
        <div className={styles.panel}>{list}</div>
      ) : (
        <div role="tabpanel" id={ids.panel} aria-labelledby={ids.tab} tabIndex={0} className={styles.panel}>
          {list}
        </div>
      )}

      {sheet?.kind === "repay" && sheetDebt && <RepaymentWizard debt={sheetDebt} suggested={sheet.amount} formatCurrency={formatCurrency} onClose={() => setSheet(null)} />}
      {sheet?.kind === "actions" && sheetDebt && (
        <DebtActionsSheet
          debt={sheetDebt}
          knownPeople={knownPeople}
          formatCurrency={formatCurrency}
          onClose={() => setSheet(null)}
          // Saved under another name: that person's page, not an empty one.
          // The last debt here gone: the list, not an empty page.
          onDeleted={() => scope.length <= 1 && navigate("/debts", { replace: true })}
          onRenamed={(name) => navigate(id ? `/debts/loan/${encodeURIComponent(id)}` : personPath(name), { replace: true })}
        />
      )}
      {sheet?.kind === "add" && <AddDebtModal defaultPerson={person.person} knownPeople={knownPeople} onClose={() => setSheet(null)} />}
    </PageShell>
  );
}

export default DebtPersonPage;

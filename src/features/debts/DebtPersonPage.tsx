import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { FiCheckCircle, FiClock } from "react-icons/fi";
import { PageShell } from "../../shared/components/PageShell";
import { PageHeader } from "../../shared/components/PageHeader";
import { PageTabs } from "../../shared/components/PageTabs";
import { PageWaiting } from "../../shared/components/PageWaiting";
import { HeroCard } from "../../shared/components/HeroCard";
import { ActionButton } from "../../shared/buttons";
import { Skeleton, SkeletonTabs } from "../../shared/components/Skeletons";
import { useSavedFlash } from "../../shared/feedback/saveFeedback";
import { useCurrencyConverter } from "../../shared/hooks/useCurrencyConverter";
import { usePageAdd } from "../../shared/hooks/usePageAdd";
import { dateFormat, firestoreToDate } from "../../shared/utils/dates";
import { usePendingRecords } from "../../shared/hooks/usePendingRecords";
import { noAnswerYet, usePageLoad } from "../../shared/hooks/usePageLoad";
import { usePageTab } from "../../shared/hooks/usePageTab";
import { pageTabIds } from "../../shared/utils/pageTabIds";
import { useDebts } from "./useDebts";
import { debtName, debtsByPerson, isLoan, personProgress } from "./debtsUtils";
import { personKey, personPath } from "./debtSides";
import { DebtCard } from "./DebtCard";
import { DebtInside } from "./DebtInside";
import { DebtActionsSheet } from "./DebtActionsSheet";
import AddDebtModal from "./AddDebtModal";
import PayManyWizard from "./PayManyWizard";
import { payableTogether } from "./payMany";
import RepaymentWizard from "./RepaymentWizard";
import styles from "./css/DebtsPage.module.css";
import type { DebtPerson, DebtWithStatus } from "../../shared/types/IndexTypes";

const TABS = ["open", "settled"] as const;
const TABS_BASE = "debt-person";

/** The page's one dialog at a time: a repayment, one over many debts, «Ενέργειες» (its forms steps inside it), or a new loan. */
type Sheet = { kind: "repay"; debtId: string; amount: number } | { kind: "actions"; debtId: string } | { kind: "payMany" } | { kind: "add" } | null;

/**
 * One person — or one debt — on a page of its own. `/debts/person/:key` is everything with a person (`key` = an
 * opaque hash of the name), under «Ενεργά · Εξοφλημένα» (`?tab=`); `/debts/loan/:id` one debt, with no tabs.
 *
 * One debt in sight is shown whole (`DebtInside`); several are a hero with their total and a `DebtCard` each, which
 * opens the debt's own page. The page opens one dialog at a time and nothing on top of it. No read of its own: the
 * debts list the device already holds (`useDebts`).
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
  // for one loan) — then the hero and the payments, as bars (R52).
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
          <div className={styles.inside}>
            <div className={styles.insideCol}>
              <Skeleton height={148} style={{ borderRadius: "var(--radius-hero)" }} />
              <Skeleton height={44} style={{ borderRadius: "var(--radius-button)" }} />
            </div>
            <div className={styles.block}>
              <Skeleton height={16} width="35%" />
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} height={34} style={{ marginTop: 12 }} />
              ))}
            </div>
          </div>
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
  const [sheet, setSheet] = useState<Sheet>(null);
  usePageAdd(t("debts.newLoanShort"), () => setSheet({ kind: "add" }));
  const id = loan?.id;
  // The debts this page is about: the loan alone, or all of the person's.
  const scope = useMemo(() => (loan ? [loan] : person.debts), [loan, person]);
  const flash = useSavedFlash("debts", useMemo(() => scope.map((d) => d.id), [scope]));
  const open = scope.filter((d) => !d.isSettled);
  const settled = scope.filter((d) => d.isSettled);

  const title = loan ? `${person.person} · ${debtName(loan, t)}` : person.person;
  // One of several with this person came from their page, a bank's loan from the list.
  const back = loan && !isLoan(loan) && person.debts.length > 1 ? personPath(person.person) : "/debts";
  const shown = id ? scope : tab === "open" ? open : settled;
  const only = shown.length === 1 ? shown[0] : undefined;
  // What it began as — the amount left is the hero's to say, once.
  const subtitle = only
    ? `${t(only.direction === "owed_by_me" ? "debts.took" : "debts.gave")} ${formatCurrency(only.amount)} · ${dateFormat("day", lang).format(firestoreToDate(only.date))}`
    : t("debts.loanCount", { count: open.length });
  // One payment over several of them: only with two or more to go over.
  const payable = useMemo(() => payableTogether(scope), [scope]);
  const { busy } = usePendingRecords();
  const sheetDebt = sheet && "debtId" in sheet ? scope.find((d) => d.id === sheet.debtId) : undefined;

  const cardOf = (d: DebtWithStatus) => ({
    debt: d,
    formatCurrency,
    locale: lang,
    className: flash(d.id),
    onRecord: (amount: number) => setSheet({ kind: "repay", debtId: d.id, amount }),
    onActions: () => setSheet({ kind: "actions", debtId: d.id }),
  });
  // The open ones together: what you owe them first, what they owe you said beside it — never netted.
  const [total, other] = personProgress(open);

  const list = only ? (
    <DebtInside key={only.id} {...cardOf(only)} named={!id} />
  ) : shown.length === 0 ? (
    <div className={`${styles.card} p-3 p-lg-4`}>
      <p className={styles.sideEmpty}>{t(tab === "open" ? "debts.personNoOpen" : "debts.personNoSettled", { name: person.person })}</p>
    </div>
  ) : (
    <div className={tab === "open" ? styles.inside : undefined}>
      {tab === "open" && total && (
        <div className={styles.insideCol}>
          <HeroCard
            tone={total.direction === "owed_by_me" ? "expense" : "income"}
            label={t(total.direction === "owed_by_me" ? "debts.leftToGive" : "debts.leftToGet")}
            value={formatCurrency(total.progress.remaining)}
            percent={total.progress.started > 0 ? (total.progress.principal / total.progress.started) * 100 : 0}
            start={`${t(total.direction === "owed_by_me" ? "debts.repaidOut" : "debts.repaidIn")} ${formatCurrency(total.progress.handedBack)}`}
            end={other ? t("debts.owesYouAmount", { amount: formatCurrency(other.progress.remaining) }) : t("debts.ofStarted", { amount: formatCurrency(total.progress.started) })}
          />
          {payable.length > 1 && (
            <div className={styles.debtButtons}>
              <ActionButton intent="secondary" className={styles.ctaMain} onClick={() => setSheet({ kind: "payMany" })} disabled={payable.some((d) => busy("debts", d.id))}>
                {t("debts.payMany.cta")}
              </ActionButton>
            </div>
          )}
        </div>
      )}
      <div className={styles.debtCards}>
        {shown.map((d) => (
          <DebtCard key={d.id} {...cardOf(d)} />
        ))}
      </div>
    </div>
  );

  const ids = pageTabIds(TABS_BASE, tab);
  return (
    <PageShell>
      {/* «Χρέη › Δέσποινα» in the shared header card, with the way back and —
          a person's page, not a single loan's — its two tabs inside it. */}
      <PageHeader
        title={
          <>
            <Link to={back} className={styles.crumb}>
              {t("debts.crumb")}
            </Link>
            <span aria-hidden> › </span>
            {title}
          </>
        }
        subtitle={subtitle}
        addLabel={t("debts.newLoanShort")}
        onAdd={() => setSheet({ kind: "add" })}
        backTo={back}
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
      {sheet?.kind === "payMany" && payable.length > 1 && <PayManyWizard person={person.person} debts={payable} formatCurrency={formatCurrency} onClose={() => setSheet(null)} />}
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

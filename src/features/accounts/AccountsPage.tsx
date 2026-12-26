import { useMemo, useState, type ReactNode } from "react";
import { toast } from "react-toastify";
import { celebrateSave, sendOff, useSavedFlash } from "../../shared/feedback/saveFeedback";
import { Alert, Badge, Card, CardBody, Col, Input, Row } from "reactstrap";
import { ActionButton } from "../../shared/buttons";
import { useTranslation } from "react-i18next";
import { FiAlertTriangle, FiCheckCircle, FiEdit2, FiPlus, FiRefreshCw, FiRepeat, FiTrash2, FiTrendingUp, FiX } from "react-icons/fi";

import { PageShell } from "../../shared/components/PageShell";
import { Skeleton, SkeletonCard, SkeletonHeading, SkeletonRows } from "../../shared/components/Skeletons";
import { PageWaiting } from "../../shared/components/PageWaiting";
import { usePageLoad } from "../../shared/hooks/usePageLoad";
import { useCurrencyConverter } from "../../shared/hooks/useCurrencyConverter";
import { useOfflineGuard } from "../../shared/hooks/useOfflineGuard";
import { currentBalance, isAfterReading, ofDeletedCard } from "../../shared/utils/balance";
import { useMoneyAccounts } from "./useMoneyAccounts";
import EditReadingModal from "./EditReadingModal";
import {
  STALE_AFTER_DAYS,
  daysSince,
  accountOf,
  accountsWithout,
  expectedByAccount,
  pendingByAccount,
  gapAccepted,
  readCheckIns,
  goalHeldTotal,
  recordsSinceByAccount,
  mainAccount,
  parseAmount,
  projectedTotal,
  withoutAccount,
  type CheckInReading,
  type MoneyAccount,
  type MoneyAccountKind,
} from "./accountsUtils";
import { ACCOUNT_ICON, CARD_COLORS, accountFinishes, accountTones } from "./accountTones";
import { BankCard, NoCard } from "./BankCard";
import AccountSheet from "./AccountSheet";
import cardStyles from "./css/BankCard.module.css";
import CheckInModal from "./CheckInModal";
import { useCategories } from "../transactions/hooks/useTransactions";
import { toISODay, dateFormat, type DateFormat } from "../../shared/utils/dates";
import AccountModal, { type AccountDraft } from "./AccountModal";
import { CushionCard } from "./CushionCard";
import DeleteAccountModal, { type GoalAnswers } from "./DeleteAccountModal";
import { usePlaceGoalMoney } from "../budget/useInvestments";
import { usePendingRecords } from "../../shared/hooks/usePendingRecords";
import { answerOrLetGo } from "../../shared/utils/pendingRecords";
import styles from "./css/AccountsPage.module.css";
import TransferWizard from "../transactions/components/TransferWizard";
import { oneRowPerMove } from "../transactions/transfers";
import { useArrivedId } from "../../shared/hooks/useArrivedId";
import { usePageAdd } from "../../shared/hooks/usePageAdd";
import { PageHeader } from "../../shared/components/PageHeader";
import { MoneyInput } from "../../shared/components/MoneyInput";
import { toastDeleted } from "../../shared/feedback/toastDeleted";
import { useWayBack } from "../../shared/hooks/useWayBack";
import { newId } from "../../shared/utils/newId";
import { round2 } from "../../shared/utils/rounding";
import { RollingFigure } from "../../shared/motion/RollingFigure";

const HISTORY_SHOWN = 6;

/** Only one account can be the one new records land in. */
/** What a bank card carries of the form: its finish and whether it can go below zero (R16). Cash carries none. */
const bankFields = (draft: AccountDraft): Partial<MoneyAccount> =>
  draft.kind === "bank" ? { ...(draft.color ? { color: draft.color } : {}), belowZero: !!draft.belowZero, ...(draft.belowZero && draft.belowZeroLimit !== undefined ? { belowZeroLimit: draft.belowZeroLimit } : {}) } : {};
/** The same fields taken off, so an edit that drops them (to cash, a limit cleared) leaves none behind. */
const withoutBankFields = (account: MoneyAccount): MoneyAccount => {
  const rest = { ...account };
  delete rest.color;
  delete rest.belowZero;
  delete rest.belowZeroLimit;
  return rest;
};

/**
 * Banks & cash: what is really there, read off the banks now and then.
 *
 * The rest of the app works out a balance from what was written down; this is
 * where it is checked against the truth, and where the difference — money that
 * went without a record — is found and shown rather than silently absorbed.
 * See `accountsUtils` for the arithmetic.
 *
 * One column on a phone, with the update button held under the thumb; two on a
 * wide screen, the money on the left and what the readings found on the right.
 */
export function AccountsPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage ?? "en";
  const { format: formatCurrency, baseCurrency } = useCurrencyConverter();
  const { accounts, setAccounts, setCheckIns, readings, latest, anchors, transactions, missing } = useMoneyAccounts();
  // The skeleton for a few seconds at most, then the page — see `usePageLoad`.
  const load = usePageLoad(missing);
  // The card just added or edited rings once its dialog has gone.
  const accountFlash = useSavedFlash("accounts", useMemo(() => accounts.map((a) => a.id), [accounts]), "card");
  // For writing down what a difference turned out to be, from inside the reading.
  const { data: categories = [] } = useCategories();
  const deleteGuard = useOfflineGuard("delete");
  const removeFromCard = usePlaceGoalMoney();
  const { busy, pendingClass } = usePendingRecords();

  const [readingOpen, setReadingOpen] = useState(false);
  // From a form that refused an amount (`SpendRefusal`): the update opens on that account.
  const [arrivedAt, arrivedDone] = useArrivedId("account");
  const [leaves, leavesDone] = useArrivedId("leaves");
  const reading = readingOpen || arrivedAt !== undefined;
  const setReading = (open: boolean) => {
    setReadingOpen(open);
    if (open) return;
    arrivedDone();
    leavesDone();
  };
  const [editing, setEditing] = useState<MoneyAccount | "new" | null>(null);
  // The floating «+» adds a card or a cash wallet here.
  // Not before the account's list has come: the accounts are saved as one list,
  // so one added to a list not yet read would write over the cards already there.
  usePageAdd(t("accounts.addTitle"), () => load === "ready" && setEditing("new"));
  const [managing, setManaging] = useState(false);
  const [deleting, setDeleting] = useState<MoneyAccount | null>(null);
  const [viewing, setViewing] = useState<MoneyAccount | null>(null);
  /** The card's window gives way to its form or the «are you sure» — cancelled there, it comes back. */
  const way = useWayBack("accounts");
  const leaveView = () => {
    way.from(viewing ? () => setViewing(viewing) : undefined);
    setViewing(null);
  };
  const [showAll, setShowAll] = useState(false);
  const [confirmUndo, setConfirmUndo] = useState(false);
  const [transferring, setTransferring] = useState(false);
  // A reading being corrected — see `EditReadingModal`.
  const [fixing, setFixing] = useState<CheckInReading | null>(null);

  const dayFmt = dateFormat("weekdayDay", lang);
  const expected = useMemo(() => expectedByAccount(accounts, latest, transactions), [accounts, latest, transactions]);
  // What each of those figures is made of, listed under the account while reading the banks.
  const pending = useMemo(() => pendingByAccount(accounts, latest, transactions), [accounts, latest, transactions]);
  const tones = useMemo(() => accountTones(accounts), [accounts]);
  const touched = useMemo(() => recordsSinceByAccount(accounts, latest, transactions), [accounts, latest, transactions]);
  const finishes = useMemo(() => accountFinishes(accounts), [accounts]);
  const projected = latest ? projectedTotal(latest, transactions) : 0;
  const inGoals = goalHeldTotal(transactions);
  const available = currentBalance(transactions, anchors.at(-1));
  // The records in the figure above. A transfer is one thing that happened, not the two halves it is written as.
  const since = latest ? oneRowPerMove(transactions.filter((tx) => isAfterReading(tx, latest.at) && !ofDeletedCard(tx, latest.cards)), { onCard: true }).length : 0;
  const age = daysSince(latest);
  const main = mainAccount(accounts);

  // Loading: the page's own header and its two columns, bars where the figures and the cards
  // will be (R52) — the total and the wallet on the left, the update and the history on the right.
  if (load === "loading") {
    return (
      <PageShell>
        <PageHeader title={t("accounts.title")} subtitle={t("accounts.subtitle")} addLabel={t("accounts.addTitle")} onAdd={() => undefined} addDisabled />
        <Row className="g-3" aria-busy>
          <Col lg={7}>
            <Card className="mb-3">
              <CardBody className="p-3 p-sm-4">
                <Skeleton height={14} width="40%" />
                <Skeleton height={34} width="55%" style={{ marginTop: 8 }} />
                <Skeleton height={11} width="70%" style={{ marginTop: 6 }} />
                <Skeleton height={10} style={{ marginTop: 14 }} />
                <div className="mt-3">
                  <SkeletonRows count={3} icon={false} />
                </div>
              </CardBody>
            </Card>
            <Card>
              <CardBody className="p-3 p-sm-4">
                <Skeleton height={14} width="30%" />
                <div className="row g-2 mt-1">
                  {[0, 1, 2, 3].map((i) => (
                    <div key={i} className="col-6">
                      <Skeleton height={96} style={{ borderRadius: "var(--radius-card)" }} />
                    </div>
                  ))}
                </div>
              </CardBody>
            </Card>
          </Col>
          <Col lg={5}>
            <Skeleton height={38} className="mb-3" style={{ borderRadius: "var(--radius-button)" }} />
            <SkeletonCard className="mb-3">
              <SkeletonHeading />
              <SkeletonRows count={2} icon={false} />
            </SkeletonCard>
            <SkeletonCard>
              <SkeletonHeading />
              <SkeletonRows count={3} icon={false} />
            </SkeletonCard>
          </Col>
        </Row>
      </PageShell>
    );
  }
  // Still nothing after the skeleton's time: the frame and a quiet line — never the first-time
  // setup, which would claim there are no accounts and, saved, write over them.
  // The «+» shows but waits for the list for the same reason.
  if (load === "waiting") {
    return (
      <PageShell>
        <PageHeader title={t("accounts.title")} subtitle={t("accounts.subtitle")} addLabel={t("accounts.addTitle")} onAdd={() => undefined} addDisabled />
        <PageWaiting />
      </PageShell>
    );
  }

  const record = (amounts: Record<string, number>) => setCheckIns((prev) => [...prev, { id: newId(), at: new Date().toISOString(), amounts }]);

  const saveAccount = (draft: AccountDraft) => {
    if (editing === "new") {
      const id = newId();
      const first = accounts.length === 0;
      // The very first account is still marked as the one uncarded records count
      // on (`mainAccount`) — no longer asked (R16); later ones are not.
      setAccounts([...accounts, { id, name: draft.name, kind: draft.kind, main: first, ...bankFields(draft) }]);
      // Joins with the others at what they are expected to hold, so adding an
      // account never shows up as money found or lost.
      record({ ...expected, [id]: draft.amount ?? 0 });
      celebrateSave({ kind: "new", collection: "accounts", id });
      toast.success(t("toasts.accountCreated", { name: draft.name }));
    } else if (editing) {
      // `main` is left as it is stored: still read for old records, no longer changed here.
      setAccounts(accounts.map((a) => (a.id === editing.id ? { ...withoutBankFields(a), name: draft.name, kind: draft.kind, ...bankFields(draft) } : a)));
      celebrateSave({ kind: "edit", collection: "accounts", id: editing.id });
      toast.success(t("toasts.accountUpdated", { name: draft.name }));
    }
    setEditing(null);
  };

  const dropAccount = ({ id, name }: MoneyAccount) => {
    setAccounts((prev) => accountsWithout(prev, id));
    setCheckIns((prev) => withoutAccount(prev, id));
    if (accounts.length === 1) setManaging(false);
    toastDeleted(t("toasts.accountDeleted", { name }));
  };

  /** `answers`: where the goals' money it kept is now. That is written first: refused, the account stays. */
  const deleteAccount = (account: MoneyAccount, answers?: GoalAnswers) => {
    if (deleteGuard.locked) return;
    if (!answers) {
      way.done();
      sendOff("accounts", account.id);
      dropAccount(account);
      setEditing(null);
      setDeleting(null);
      return;
    }
    return answerOrLetGo(() => removeFromCard.mutateAsync({ accountId: account.id, accounts, ...answers, note: t("accounts.goalMoney.goneNote") }), {
      records: [["accounts", account.id], ...answers.goals.map((goal) => ["investmentGoals", goal.id] as const)],
      close: () => {
        way.done();
        setDeleting((open) => (open?.id === account.id ? null : open));
      },
      succeeded: () => dropAccount(account),
      failed: () => toast.error(t("toasts.accountDeleteFailed", { name: account.name })),
    });
  };

  const undoLatest = () => {
    if (!latest || deleteGuard.locked) return;
    setCheckIns((prev) => prev.filter((c) => c.id !== latest.checkIn.id));
    setConfirmUndo(false);
    toastDeleted(t("toasts.readingDeleted"));
  };

  const accountName = (id: string) => accounts.find((a) => a.id === id)?.name ?? "";

  const describe = (r: CheckInReading, index: number): { text: string; color: string; tone: string } => {
    if (index === 0) return { text: t("accounts.historyFirst"), color: "secondary-subtle", tone: "text-secondary-emphasis" };
    if (r.unlogged === undefined || r.unlogged === 0) {
      return r.added.length > 0
        ? { text: t("accounts.historyAdded", { name: r.added.map(accountName).join(", ") }), color: "primary-subtle", tone: "text-primary-emphasis" }
        : { text: t("accounts.historyAllWritten"), color: "success-subtle", tone: "text-success-emphasis" };
    }
    return r.unlogged < 0
      ? { text: t("accounts.historyMissing", { amount: formatCurrency(-r.unlogged) }), color: "warning-subtle", tone: "text-warning-emphasis" }
      : { text: t("accounts.historyExtra", { amount: formatCurrency(r.unlogged) }), color: "info-subtle", tone: "text-info-emphasis" };
  };

  const history = readings.map((r, i) => ({ r, i })).reverse();
  const positiveTotal = accounts.reduce((sum, a) => sum + Math.max(0, expected[a.id] ?? 0), 0);

  if (accounts.length === 0) {
    return (
      <PageShell>
        <PageHeader title={t("accounts.title")} subtitle={t("accounts.subtitle")} />
        <Row className="justify-content-center">
          <Col lg={7} xl={6}>
            <Setup
              baseCurrency={baseCurrency}
              onSave={(rows) => {
                const created = rows.map((row, i) => ({ id: newId() + i, name: row.name, kind: row.kind }));
                const mainId = (created.find((a) => a.kind === "bank") ?? created[0]).id;
                setAccounts(created.map((a) => ({ ...a, main: a.id === mainId })));
                record(Object.fromEntries(created.map((a, i) => [a.id, rows[i].amount])));
                toast.success(t("toasts.accountsCreated", { count: created.length }));
              }}
            />
          </Col>
        </Row>
      </PageShell>
    );
  }

  // Money moved between two accounts is written here, beside reading them:
  // 200 out of Revolut as cash, and both accounts already say so at the next
  // update — no correcting either by hand.
  const updateButton = (
    <div className="d-flex gap-2">
      <ActionButton intent="confirm" className="flex-grow-1 fw-semibold" onClick={() => setReading(true)}>
        <FiRefreshCw size={17} className="me-2" aria-hidden />
        {t("accounts.update")}
      </ActionButton>
      {accounts.length > 1 && (
        <ActionButton intent="accent" className="flex-shrink-0 fw-semibold" onClick={() => setTransferring(true)}>
          <FiRepeat size={16} className="me-2" aria-hidden />
          {t("transactions.transfer.title")}
        </ActionButton>
      )}
    </div>
  );

  return (
    <PageShell>
      {/* The shared header card; its «+» says the words the floating «+» says. */}
      <PageHeader title={t("accounts.title")} subtitle={t("accounts.subtitle")} addLabel={t("accounts.addTitle")} onAdd={() => setEditing("new")} />

      <Row className="g-3">
        <Col lg={7}>
          {/* ── The total ── */}
          <Card className="mb-3">
            <CardBody className="p-3 p-sm-4">
              <div className="stat-head">{latest && since === 0 ? t("accounts.totalRead", { date: dayFmt.format(latest.at) }) : t("accounts.totalNow")}</div>
              <div className={styles.total}><RollingFigure>{formatCurrency(projected)}</RollingFigure></div>
              {latest && <div className="small text-body-secondary">{since > 0 ? t("accounts.sinceReading", { date: dayFmt.format(latest.at), count: since }) : t("accounts.nothingSince")}</div>}

              {positiveTotal > 0 && accounts.length > 1 && (
                <div className={styles.shareBar} role="img" aria-label={accounts.map((a) => `${a.name} ${formatCurrency(expected[a.id] ?? 0)}`).join(", ")}>
                  {accounts.map((a) =>
                    (expected[a.id] ?? 0) > 0 ? <span key={a.id} style={{ width: `${((expected[a.id] ?? 0) / positiveTotal) * 100}%`, background: tones[a.id] }} /> : null,
                  )}
                </div>
              )}

              {/* What sits in goals is in these banks too, but it is not money
                  to spend — so the figure the rest of the app calls "money you
                  have" is this one less that. */}
              {inGoals !== 0 && (
                <dl className={styles.sum}>
                  <div>
                    <dt>{t("accounts.sumBanks")}</dt>
                    <dd>{formatCurrency(projected)}</dd>
                  </div>
                  <div>
                    <dt>{t("accounts.sumGoals")}</dt>
                    <dd style={{ color: "var(--color-goal-text)" }}>−{formatCurrency(inGoals)}</dd>
                  </div>
                  <div className={styles.sumTotal}>
                    <dt>{t("accounts.sumAvailable")}</dt>
                    <dd style={{ color: available < 0 ? "var(--color-expense-text)" : "var(--color-income-text)" }}>{formatCurrency(available)}</dd>
                  </div>
                </dl>
              )}
            </CardBody>
          </Card>

          {/* ── The accounts, as the cards in your wallet ── */}
          <Card className="mb-3">
            <CardBody className="p-3">
              {/* Room between the title row and the cards: the row was close enough to
                  read as part of the first card. */}
              <div className={`d-flex justify-content-between align-items-center ${styles.listHead}`}>
                <span className="small fw-semibold text-body-secondary">{t("accounts.listTitle", { count: accounts.length })}</span>
                <ActionButton intent="link" size="sm" className="p-0 text-decoration-none" onClick={() => setManaging((m) => !m)} aria-pressed={managing}>
                  {managing ? (
                    t("accounts.done")
                  ) : (
                    <>
                      <FiEdit2 size={13} className="me-1" aria-hidden />
                      {t("accounts.manage")}
                    </>
                  )}
                </ActionButton>
              </div>

              <div className={cardStyles.grid}>
                {accounts.map((account) => {
                  const moved = (touched[account.id] ?? 0) > 0;
                  const note = moved ? t("accounts.estimatedShort") : latest && account.id in latest.checkIn.amounts ? dayFmt.format(latest.at) : t("accounts.notRead");
                  return (
                    <div key={account.id} className={`position-relative ${pendingClass("accounts", account.id)}`} aria-busy={busy("accounts", account.id) || undefined}>
                      <BankCard
                        name={account.name}
                        kind={account.kind}
                        finish={finishes[account.id]}
                        amount={formatCurrency(expected[account.id] ?? 0)}
                        note={note}
                        onClick={() => setViewing(account)}
                        label={t("accounts.openAccount", { name: account.name })}
                        className={accountFlash(account.id)}
                      />
                      {managing && (
                        <button
                          type="button"
                          className={styles.cardDelete}
                          onClick={() => setDeleting(account)}
                          disabled={deleteGuard.locked}
                          title={deleteGuard.reason}
                          aria-label={t("accounts.deleteNamed", { name: account.name })}
                        >
                          <FiTrash2 size={14} aria-hidden />
                        </button>
                      )}
                    </div>
                  );
                })}
                <NoCard title={`+ ${t("accounts.add")}`} hint={t("accounts.addHint")} onClick={() => setEditing("new")} />
              </div>
            </CardBody>
          </Card>

        </Col>

        <Col lg={5}>
          {/* In the page, on every screen, at the size of every other button.
              Docked to the foot of a phone it stayed over the page as it
              scrolled and ran under the corner bubble. */}
          <div className="mb-3">{updateButton}</div>

          <LatestFinding
            latest={latest}
            count={readings.length}
            formatCurrency={formatCurrency}
            dayFmt={dayFmt}
            onFix={() => setFixing(latest ?? null)}
            onAccept={() => {
              if (!latest) return;
              setCheckIns((prev) => prev.map((c) => (c.id === latest.checkIn.id ? { ...c, acceptedGap: latest.unlogged } : c)));
              toast.success(t("toasts.saved"));
            }}
          />

          {age !== undefined && age >= STALE_AFTER_DAYS && (
            <Alert color="warning" className="small py-2 d-flex gap-2 align-items-start">
              <FiAlertTriangle size={16} className="flex-shrink-0 mt-1" aria-hidden />
              <span>{t("accounts.stale", { count: age })}</span>
            </Alert>
          )}

          {readings.length > 0 && (
            <Card className="mb-3">
              <CardBody className="pt-2 pb-2 px-3">
                <div className="d-flex justify-content-between align-items-center pt-1 pb-1">
                  <span className="small fw-semibold text-body-secondary">{t("accounts.history")}</span>
                  {readings.length > 1 && !confirmUndo && (
                    <ActionButton intent="link" size="sm" className="p-0 text-decoration-none" onClick={() => setConfirmUndo(true)} disabled={deleteGuard.locked} title={deleteGuard.reason}>
                      {t("accounts.undoLatest")}
                    </ActionButton>
                  )}
                </div>
                {confirmUndo && (
                  <Alert color="warning" className="small py-2 mb-2">
                    <div className="mb-2">{t("accounts.undoConfirm")}</div>
                    <div className="d-flex gap-2">
                      <ActionButton intent="cancel" size="sm" onClick={() => setConfirmUndo(false)}>
                        {t("common.cancel")}
                      </ActionButton>
                      <ActionButton intent="destroy" size="sm" onClick={undoLatest} disabled={deleteGuard.locked}>
                        {t("accounts.undoYes")}
                      </ActionButton>
                    </div>
                  </Alert>
                )}
                {(showAll ? history : history.slice(0, HISTORY_SHOWN)).map(({ r, i }) => {
                  const said = describe(r, i);
                  return (
                    <div key={r.checkIn.id} className={styles.history}>
                      <span style={{ minWidth: 0 }}>
                        <span className="fw-semibold" style={{ fontVariantNumeric: "tabular-nums" }}>
                          {formatCurrency(r.total)}
                        </span>
                        <span className={styles.when}>{dayFmt.format(r.at)}</span>
                      </span>
                      <Badge pill color={said.color} className={`${said.tone} text-wrap text-end fw-semibold`} style={{ fontSize: "var(--fs-small)" }}>
                        {said.text}
                      </Badge>
                    </div>
                  );
                })}
                {!showAll && history.length > HISTORY_SHOWN && (
                  <ActionButton intent="link" size="sm" className="p-0 text-decoration-none" onClick={() => setShowAll(true)}>
                    {t("accounts.showAll", { count: history.length })}
                  </ActionButton>
                )}
              </CardBody>
            </Card>
          )}

          <CushionCard available={available} formatCurrency={formatCurrency} />

          <details className={`${styles.how} mb-3`}>
            <summary>{t("accounts.howTitle")}</summary>
            <p>{t("accounts.howItWorks")}</p>
          </details>
        </Col>
      </Row>

      {reading && (
        <CheckInModal
          accounts={accounts}
          expected={expected}
          pending={pending}
          tones={tones}
          baseCurrency={baseCurrency}
          formatCurrency={formatCurrency}
          categories={categories}
          earliest={latest ? toISODay(latest.at) : undefined}
          focus={arrivedAt}
          leaves={leaves === undefined ? undefined : Number(leaves)}
          onSave={(amounts) => {
            record(amounts);
            setReading(false);
            toast.success(t("toasts.readingSaved"));
          }}
          onClose={() => setReading(false)}
        />
      )}
      {viewing && (
        <AccountSheet
          account={viewing}
          finish={finishes[viewing.id] ?? "blue"}
          holds={expected[viewing.id] ?? 0}
          isMain={viewing.id === main?.id && accounts.length > 1}
          readAt={latest && viewing.id in latest.checkIn.amounts ? latest.at : undefined}
          readAmount={latest?.checkIn.amounts[viewing.id]}
          movements={transactions.filter((tx) => accountOf(tx, accounts, main) === viewing.id && (tx.accountId === viewing.id || (!!latest && isAfterReading(tx, latest.at))))}
          formatCurrency={formatCurrency}
          dateFmt={dayFmt}
          deleteLocked={deleteGuard.locked}
          onEdit={() => {
            setEditing(viewing);
            leaveView();
          }}
          onDelete={() => {
            setDeleting(viewing);
            leaveView();
          }}
          onClose={() => setViewing(null)}
        />
      )}
      {editing && (
        <AccountModal
          // A new card starts in a finish no other card has, so two never look alike by default.
          defaultColor={editing === "new" ? (CARD_COLORS.find((c) => !Object.values(finishes).includes(c)) ?? "blue") : finishes[editing.id]}
          account={editing === "new" ? undefined : editing}
          baseCurrency={baseCurrency}
          onSave={saveAccount}
          onClose={() => {
            setEditing(null);
            way.back();
          }}
        />
      )}
      {transferring && <TransferWizard onClose={() => setTransferring(false)} />}
      {fixing && (
        <EditReadingModal
          accounts={accounts}
          amounts={fixing.checkIn.amounts}
          dateLabel={dayFmt.format(fixing.at)}
          tones={tones}
          baseCurrency={baseCurrency}
          formatCurrency={formatCurrency}
          // The page's own sum, run over the readings as they would be with
          // these figures — what the finding will say once saved.
          gapFor={(amounts) =>
            readCheckIns(
              readings.map((r) => (r.checkIn.id === fixing.checkIn.id ? { ...r.checkIn, amounts } : r.checkIn)),
              accounts,
              transactions,
            ).find((r) => r.checkIn.id === fixing.checkIn.id)?.unlogged
          }
          onSave={(amounts) => {
            // Corrected figures are a new answer: an earlier "that is right" no longer applies.
            setCheckIns((prev) => prev.map((c) => (c.id === fixing.checkIn.id ? { id: c.id, at: c.at, amounts } : c)));
            setFixing(null);
            toast.success(t("toasts.readingUpdated"));
          }}
          onClose={() => setFixing(null)}
        />
      )}
      {deleting && <DeleteAccountModal account={deleting} onConfirm={(answers) => deleteAccount(deleting, answers)} onClose={() => { setDeleting(null); way.back(); }} />}
    </PageShell>
  );
}

/** What the most recent reading found, said once and plainly. */
function LatestFinding({
  latest,
  count,
  formatCurrency,
  dayFmt,
  onFix,
  onAccept,
}: {
  latest: CheckInReading | undefined;
  count: number;
  formatCurrency: (n: number) => string;
  dayFmt: DateFormat;
  /** The figures were typed wrong: open them to correct. */
  onFix: () => void;
  /** The difference is real: keep it, and stop saying so. */
  onAccept: () => void;
}) {
  const { t } = useTranslation();
  if (!latest) return null;
  const date = dayFmt.format(latest.at);
  const box = (color: string, Icon: typeof FiCheckCircle, text: string, actions?: ReactNode) => (
    <Alert color={color} className="small py-2 d-flex gap-2 align-items-start" data-tour="accounts-finding">
      <Icon size={16} className="flex-shrink-0 mt-1" aria-hidden />
      <span>
        {text}
        {actions}
      </span>
    </Alert>
  );

  // The first reading has nothing before it to compare with, except what the
  // app had been saying — worth showing once, since it is the reason to start.
  if (count === 1) {
    if (latest.appSaid === undefined) return null;
    const gap = round2(latest.total - latest.appSaid);
    return box("info", FiTrendingUp, t("accounts.firstFinding", { said: formatCurrency(latest.appSaid), gap: `${gap > 0 ? "+" : gap < 0 ? "−" : ""}${formatCurrency(Math.abs(gap))}` }));
  }

  if (latest.unlogged === undefined) return null;
  if (latest.unlogged === 0) return box("success", FiCheckCircle, t("accounts.findingClean", { date }));
  // Said once; once accepted, quiet until the difference itself changes.
  if (gapAccepted(latest)) return null;
  // Two ways out, which mean different things: the figures were typed wrong
  // (correct them, and nothing was missing), or the money really went (keep
  // it, and it stays in the month as spent without a record).
  const actions = (
    <span className="d-flex flex-wrap gap-2 mt-2">
      <ActionButton intent="accent" size="sm" onClick={onFix}>
        {t("accounts.fixReading")}
      </ActionButton>
      <ActionButton intent="secondary" size="sm" onClick={onAccept}>
        {t("accounts.acceptGap")}
      </ActionButton>
    </span>
  );
  return latest.unlogged < 0
    ? box("warning", FiAlertTriangle, t("accounts.findingMissing", { date, amount: formatCurrency(-latest.unlogged) }), actions)
    : box("info", FiTrendingUp, t("accounts.findingExtra", { date, amount: formatCurrency(latest.unlogged) }), actions);
}

interface SetupRow {
  key: number;
  name: string;
  kind: MoneyAccountKind;
  amount: string;
}

/**
 * The first visit: every account at once, so the first reading is a whole
 * picture and can be held up against what the app had been saying.
 */
function Setup({ baseCurrency, onSave }: { baseCurrency: string; onSave: (rows: { name: string; kind: MoneyAccountKind; amount: number }[]) => void }) {
  const { t } = useTranslation();
  const [rows, setRows] = useState<SetupRow[]>([
    { key: 1, name: "", kind: "bank", amount: "" },
    { key: 2, name: t("accounts.kindCash"), kind: "cash", amount: "" },
  ]);
  const [touched, setTouched] = useState(false);

  const update = (key: number, patch: Partial<SetupRow>) => setRows((all) => all.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  // A row left completely empty is a row not wanted, not a mistake.
  const filled = rows.filter((r) => r.name.trim() !== "" || r.amount.trim() !== "");
  const problems = filled.filter((r) => r.name.trim() === "" || parseAmount(r.amount) === undefined);
  const ready = filled.length > 0 && problems.length === 0;
  const tones = accountTones(rows.map((r) => ({ id: String(r.key), kind: r.kind })));

  const save = () => {
    setTouched(true);
    if (!ready) return;
    onSave(filled.map((r) => ({ name: r.name.trim(), kind: r.kind, amount: parseAmount(r.amount) as number })));
  };

  return (
    <Card>
      <CardBody className="p-3 p-sm-4">
        <h2 className="h5 fw-semibold mb-1">{t("accounts.setupTitle")}</h2>
        <p className="small text-body-secondary">{t("accounts.setupHint")}</p>

        {rows.map((row) => {
          const isFilled = row.name.trim() !== "" || row.amount.trim() !== "";
          return (
            <div key={row.key} className={styles.row}>
              <button
                type="button"
                className={`${styles.tile} border-0`}
                style={{ ["--tone" as string]: tones[String(row.key)] }}
                aria-label={t("accounts.kindToggle")}
                title={t("accounts.kindToggle")}
                onClick={() => update(row.key, { kind: row.kind === "bank" ? "cash" : "bank" })}
              >
                {ACCOUNT_ICON[row.kind]}
              </button>
              {/* Name over amount on a phone, so neither is squeezed to a few
                  letters; side by side once there is room. */}
              <div className="flex-grow-1 d-flex flex-column flex-sm-row gap-2" style={{ minWidth: 0 }}>
                <Input
                  value={row.name}
                  placeholder={row.kind === "bank" ? t("accounts.namePlaceholderBank") : t("accounts.kindCash")}
                  aria-label={t("accounts.name")}
                  invalid={touched && isFilled && row.name.trim() === ""}
                  onChange={(e) => update(row.key, { name: e.target.value })}
                  maxLength={40}
                  style={{ fontSize: 16, minWidth: 0 }}
                />
                <MoneyInput
                  className={styles.setupAmount}
                  type="text"
                  currency={baseCurrency}
                  ariaLabel={t("accounts.holdsNow")}
                  value={row.amount}
                  invalid={touched && isFilled && parseAmount(row.amount) === undefined}
                  onChange={(amount) => update(row.key, { amount })}
                />
              </div>
              {rows.length > 1 && (
                <ActionButton intent="link" className="p-1 text-body-secondary flex-shrink-0" aria-label={t("accounts.removeRow")} onClick={() => setRows((all) => all.filter((r) => r.key !== row.key))}>
                  <FiX size={18} aria-hidden />
                </ActionButton>
              )}
            </div>
          );
        })}

        <ActionButton
          intent="link"
          size="sm"
          className="px-0 text-decoration-none"
          onClick={() => setRows((all) => [...all, { key: Math.max(0, ...all.map((r) => r.key)) + 1, name: "", kind: "bank", amount: "" }])}
        >
          <FiPlus size={14} className="me-1" aria-hidden />
          {t("accounts.setupAnother")}
        </ActionButton>

        <ActionButton intent="save" size="lg" className="w-100 mt-3 fw-semibold" onClick={save} disabled={touched && !ready}>
          {t("accounts.setupSave")}
        </ActionButton>

        <details className={`${styles.how} mt-3`}>
          <summary>{t("accounts.howTitle")}</summary>
          <p>{t("accounts.howItWorks")}</p>
        </details>
      </CardBody>
    </Card>
  );
}

export default AccountsPage;

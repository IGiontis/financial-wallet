import { useMemo, useState } from "react";
import { FormFeedback, Modal, ModalBody, ModalFooter, ModalHeader } from "reactstrap";
import { ActionButton } from "../../shared/buttons";
import { useTranslation } from "react-i18next";
import { FiPlus } from "react-icons/fi";
import type { Category } from "../../shared/types/IndexTypes";
import GapRecordSheet from "./GapRecordSheet";
import { parseAmount, type MoneyAccount, type PendingRecord } from "./accountsUtils";
import { firestoreToDate, dateFormat } from "../../shared/utils/dates";

/** How many records a row lists before it says how many more. */
const PENDING_SHOWN = 3;
import { ACCOUNT_ICON } from "./accountTones";
import styles from "./css/AccountsPage.module.css";
import { FORM_MODAL } from "../../shared/components/formModal";
import { RequiredMark } from "../../shared/components/RequiredMark";
import { MoneyInput } from "../../shared/components/MoneyInput";

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Reading the banks: one box per account, each already holding what the app
 * expects to be there.
 *
 * Prefilled because most weeks most accounts are right, and typing a figure
 * that is already correct is the kind of chore that ends a habit. Only the ones
 * that differ need touching; each shows its own difference as it is typed, and
 * the total one sits at the foot of the sheet, beside the button that saves it.
 *
 * Where a figure differs, the row offers to write down what the difference
 * was while the person is here — see `GapRecordSheet`. Doing so moves what the
 * app expected by the same amount, so the difference closes by itself; leaving
 * it alone keeps it a difference.
 *
 * Under each account, the records its prefilled figure already counts — see
 * `pendingByAccount`. A record with no card is counted on the main account and
 * says so; when the bank's figure will not match, that line is usually why.
 */
export default function CheckInModal({
  accounts,
  expected,
  pending = {},
  tones,
  baseCurrency,
  formatCurrency,
  categories,
  earliest,
  focus,
  leaves,
  onSave,
  onClose,
}: {
  accounts: MoneyAccount[];
  /** Account id → what the app expects now. Empty when there is nothing to expect. */
  expected: Record<string, number>;
  /** Account id → the records since the last reading counted in its figure. */
  pending?: Record<string, PendingRecord[]>;
  tones: Record<string, string>;
  baseCurrency: string;
  formatCurrency: (n: number) => string;
  categories: Category[];
  /** "YYYY-MM-DD": the last reading's day, the earliest a record of the difference can be. */
  earliest?: string;
  /** The account to start on: the reader comes from a form it had too little for. */
  focus?: string;
  /** What that form will take off this reading once saved. */
  leaves?: number;
  onSave: (amounts: Record<string, number>) => void;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation();
  // Written the way the keyboard in this language writes it: 1842,30 in Greek.
  const asInput = useMemo(() => {
    const fmt = new Intl.NumberFormat(i18n.resolvedLanguage ?? "en", { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false });
    return (n: number | undefined) => (n === undefined ? "" : fmt.format(n));
  }, [i18n.resolvedLanguage]);

  const [gap, setGap] = useState<{ account: MoneyAccount; change: number } | null>(null);
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(accounts.map((a) => [a.id, asInput(expected[a.id])])));

  const parsed = accounts.map((a) => ({ id: a.id, value: parseAmount(values[a.id] ?? "") }));
  const valid = parsed.every((p) => p.value !== undefined);
  const hasExpectation = accounts.some((a) => expected[a.id] !== undefined);
  const expectedTotal = round2(accounts.reduce((sum, a) => sum + (expected[a.id] ?? 0), 0));
  const total = round2(parsed.reduce((sum, p) => sum + (p.value ?? 0), 0));
  const difference = round2(total - expectedTotal);
  const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${formatCurrency(Math.abs(n))}`;
  const dayFmt = dateFormat("dayShort", i18n.resolvedLanguage ?? "en");
  const toneOf = (n: number) => (n < 0 ? "var(--color-expense-text)" : n > 0 ? "var(--color-income-text)" : undefined);

  // Save is always pressable (R45): pressed with a figure missing, it refuses
  // and the empty box turns red and says what it needs.
  const [tried, setTried] = useState(false);
  const save = () => {
    if (!valid) {
      setTried(true);
      return;
    }
    onSave(Object.fromEntries(parsed.map((p) => [p.id, p.value as number])));
  };

  return (
    <Modal {...FORM_MODAL} isOpen toggle={onClose} onOpened={() => focus && document.getElementById(`read-${focus}`)?.focus()} centered scrollable fullscreen="sm">
      <ModalHeader toggle={onClose}>{t("accounts.readTitle")}</ModalHeader>
      <ModalBody>
        <p className="small text-body-secondary mb-2">{t(hasExpectation ? "accounts.readHint" : "accounts.readHintFirst")}</p>

        {accounts.map((account) => {
          const raw = values[account.id] ?? "";
          const value = parseAmount(raw);
          const bad = (tried || raw.trim() !== "") && value === undefined;
          const change = value !== undefined && expected[account.id] !== undefined ? round2(value - expected[account.id]) : 0;
          return (
            <div key={account.id} className={styles.row}>
              <span className={styles.tile} style={{ ["--tone" as string]: tones[account.id] }} aria-hidden>
                {ACCOUNT_ICON[account.kind]}
              </span>
              <div className="flex-grow-1" style={{ minWidth: 0 }}>
              <label htmlFor={`read-${account.id}`} className="d-block">
                {/* Every place is read: the check-in saves only with all of them filled in. */}
                {/* The star outside the name's ellipsis, so a long name cannot hide it. */}
                <span className="d-flex align-items-baseline">
                  <span className={styles.name}>{account.name}</span>
                  <RequiredMark />
                </span>
                {expected[account.id] !== undefined &&
                  (change === 0 ? (
                    <span className={styles.note}>{t("accounts.expectedWas", { amount: formatCurrency(expected[account.id]) })}</span>
                  ) : (
                    <span className={styles.delta} style={{ color: toneOf(change) }}>
                      {t("accounts.changeFrom", { change: signed(change), amount: formatCurrency(expected[account.id]) })}
                    </span>
                  ))}
              </label>
              {(pending[account.id]?.length ?? 0) > 0 && (
                <div className={styles.pending}>
                  <span className={styles.pendingHead}>{t("accounts.pendingIncludes")}</span>
                  <ul className={styles.pendingList}>
                    {pending[account.id].slice(0, PENDING_SHOWN).map(({ tx, delta, assumed }) => (
                      <li key={tx.id}>
                        <span style={{ color: toneOf(delta) }}>{signed(delta)}</span> · {tx.description || t("accounts.pendingNoName")} · {dayFmt.format(firestoreToDate(tx.date))}
                        {assumed && <span className={styles.pendingNoCard}>{t("accounts.pendingNoCard")}</span>}
                      </li>
                    ))}
                  </ul>
                  {pending[account.id].length > PENDING_SHOWN && <span className={styles.pendingHead}>{t("accounts.pendingMore", { count: pending[account.id].length - PENDING_SHOWN })}</span>}
                </div>
              )}
              {change !== 0 && (
                <button type="button" className={styles.gapAsk} onClick={() => setGap({ account, change })}>
                  <FiPlus size={13} aria-hidden /> {t(change < 0 ? "accounts.gap.askOut" : "accounts.gap.askIn")}
                </button>
              )}
              {account.id === focus && !!leaves && <span className={`${styles.note} d-block mt-1`}>{t("accounts.way.alreadyLeft", { amount: formatCurrency(leaves) })}</span>}
              </div>
              <MoneyInput
                className={styles.readInput}
                id={`read-${account.id}`}
                required
                type="text"
                currency={baseCurrency}
                value={raw}
                invalid={bad}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(typed) => setValues((v) => ({ ...v, [account.id]: typed }))}
              >
                <FormFeedback>{t(raw.trim() === "" ? "validation.amountRequired" : "validation.amountNumber")}</FormFeedback>
              </MoneyInput>
            </div>
          );
        })}

        {hasExpectation && valid && difference !== 0 && (
          <p className="small text-body-secondary mt-3 mb-0">{t(difference < 0 ? "accounts.notWrittenHint" : "accounts.cameUnwrittenHint")}</p>
        )}
      </ModalBody>

      {gap && (
        <GapRecordSheet
          accountId={gap.account.id}
          accountName={gap.account.name}
          change={gap.change}
          categories={categories}
          accounts={accounts}
          earliest={earliest}
          baseCurrency={baseCurrency}
          formatCurrency={formatCurrency}
          onClose={() => setGap(null)}
        />
      )}

      {/* The answer sits by the button, where the eye already is when saving. */}
      <ModalFooter className="d-block">
        <div className="d-flex justify-content-between align-items-baseline gap-2 mb-2" style={{ fontSize: "var(--fs-text)" }}>
          <span className="text-body-secondary">
            {hasExpectation ? t("accounts.expectedVsHave", { expected: formatCurrency(expectedTotal), have: valid ? formatCurrency(total) : "—" }) : t("accounts.youHaveTotal", { have: valid ? formatCurrency(total) : "—" })}
          </span>
          {hasExpectation && valid && (
            <span className="fw-semibold text-nowrap" style={{ color: toneOf(difference), fontVariantNumeric: "tabular-nums" }}>
              {difference === 0 ? `✓ ${t("accounts.allWritten")}` : `${difference < 0 ? t("accounts.notWritten") : t("accounts.cameUnwritten")} ${signed(difference)}`}
            </span>
          )}
        </div>
        <div className="d-flex gap-2">
          <ActionButton intent="cancel" onClick={onClose} className="flex-grow-1">
            {t("common.cancel")}
          </ActionButton>
          <ActionButton intent="save" onClick={save} className="flex-grow-1 fw-semibold">
            {t("common.save")}
          </ActionButton>
        </div>
      </ModalFooter>
    </Modal>
  );
}

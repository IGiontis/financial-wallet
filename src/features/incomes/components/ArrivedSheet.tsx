import { useMemo, useState } from "react";
import { Alert, FormFeedback, FormGroup, Label, Modal, ModalBody, ModalHeader } from "reactstrap";
import { ActionButton } from "../../../shared/buttons";
import { useTranslation } from "react-i18next";
import { FiCheck } from "react-icons/fi";
import { addMonths, startOfDay } from "date-fns";
import type { Category } from "../../../shared/types/IndexTypes";
import { DateField } from "../../../shared/components/DateField";
import { useCurrencyConverter } from "../../../shared/hooks/useCurrencyConverter";
import { parseISODay, toISODay, toISOMonth, happenedDayError } from "../../../shared/utils/dates";
import { categoryLabel } from "../../../shared/utils/categories";
import { isPausedOn } from "../../bills/billsUtils";
import { accountMissing, chosenAccount, type MoneyAccount } from "../../accounts/accountsUtils";
import { bankAnswerDate, isOnReadingDay, isSettled, type ArrivalInput, type ExpectedAmount, type Income, type IncomeStatus } from "../incomesUtils";
import type { IncomeFormats } from "../incomeText";
import { CashIcon } from "../../accounts/CashIcon";
import segmented from "../../../shared/css/Segmented.module.css";
import styles from "../css/IncomesPage.module.css";
import { FORM_MODAL, moneyToneHead } from "../../../shared/components/formModal";
import { DialogFooter } from "../../../shared/components/DialogFooter";
import { RequiredMark } from "../../../shared/components/RequiredMark";
import { MoneyInput } from "../../../shared/components/MoneyInput";

// «Ήρθε»: four fields and one button.
//
//   Πόσα ήρθαν — the figure, or for a variable income its mean, with the
//                 reminder to write what actually came.
//   Πότε       — today; from the bank question, no later than the reading.
//   Πού μπήκαν — the income's own account if it names one; else asked, never
//                 assumed (item 97a) — only one place, and that one is it.
//   Για τον μήνα — which time it settles, like a bill's period: money that
//                 comes early is still for the month it is for.
//
// It writes an ordinary income transaction (see `arrivalTransaction`), so
// there is nothing here that the Transactions page cannot show or undo.
//
// Two steps: the fields, then what will be written — amount, day, account,
// which time it settles — and only «Καταχώριση» there writes it. A figure
// different from the usual one is said so on the check, since this is where
// "the salary was 1.380 this time" gets typed.

export interface ArrivedSheetProps {
  income: Income;
  /** The time it was opened for. */
  status: IncomeStatus;
  /** Every time of this income the page knows — the choices for «Για τον μήνα». */
  options: IncomeStatus[];
  expected: ExpectedAmount;
  /** Set when opened from «Ναι, ήταν μέσα»: the date may not pass the reading. */
  readingAt?: Date;
  accounts: MoneyAccount[];
  category?: Category;
  f: IncomeFormats;
  onConfirm: (status: IncomeStatus, input: ArrivalInput) => void;
  onClose: () => void;
}

interface Choice {
  key: string;
  label: string;
  status?: IncomeStatus;
  note?: string;
}

/**
 * The times around the one opened: last month, this one, next. A monthly
 * income names them by month and shows a paused month as such («Αύγ · παύση»),
 * so the gap is explained rather than missing; weekly and yearly ones name
 * them by day.
 */
function choicesFor(income: Income, status: IncomeStatus, options: IncomeStatus[], f: IncomeFormats, t: (key: string) => string): Choice[] {
  const mine = options.filter((s) => s.incomeId === income.id);
  if (income.frequency === "monthly") {
    return [-1, 0, 1].flatMap((offset): Choice[] => {
      const month = addMonths(new Date(status.date.getFullYear(), status.date.getMonth(), 1), offset);
      const key = toISOMonth(month);
      const found = offset === 0 ? status : mine.find((s) => s.forMonth === key);
      const label = f.monthShort.format(month);
      if (found) return [{ key: found.key, label, status: found, note: offset !== 0 && isSettled(found) ? t("incomes.arrived.alreadyIn") : undefined }];
      if (isPausedOn({ pause: income.pause }, month)) return [{ key, label, note: t("incomes.arrived.paused") }];
      return [];
    });
  }
  const index = mine.findIndex((s) => s.key === status.key);
  const around = index < 0 ? [status] : mine.slice(Math.max(0, index - 1), index + 2);
  return around.map((s) => ({ key: s.key, label: f.dayMonthShort.format(s.date), status: s, note: s.key !== status.key && isSettled(s) ? t("incomes.arrived.alreadyIn") : undefined }));
}

export default function ArrivedSheet({ income, status, options, expected, readingAt, accounts, category, f, onConfirm, onClose }: ArrivedSheetProps) {
  const { t } = useTranslation();
  const { format, convert, convertToBase, baseCurrency, displayCurrency } = useCurrencyConverter();

  const choices = useMemo(() => choicesFor(income, status, options, f, t), [income, status, options, f, t]);
  const [chosenKey, setChosenKey] = useState(status.key);
  const chosen = choices.find((c) => c.key === chosenKey)?.status ?? status;

  const readingDay = readingAt ? startOfDay(readingAt) : undefined;
  const [amount, setAmount] = useState(() => String(Number(convert(status.expected).toFixed(2))));
  const [date, setDate] = useState(() => toISODay(readingAt ? bankAnswerDate(status, readingAt) : new Date()));
  const ownAccount = income.accountId && accounts.some((a) => a.id === income.accountId) ? income.accountId : undefined;
  const [accountId, setAccountId] = useState(ownAccount ?? "");
  const placeMissing = accountMissing(accounts, accountId);
  const place = chosenAccount(accounts, accountId);
  const [touched, setTouched] = useState(false);
  const [reviewing, setReviewing] = useState(false);

  const typed = Number(amount.replace(",", "."));
  const amountError = !Number.isFinite(typed) || amount.trim() === "" ? "validation.amountRequired" : typed <= 0 ? "validation.amountPositive" : typed > 1_000_000 ? "validation.amountTooLarge" : undefined;
  const day = parseISODay(date);
  // «Ήρθε» happened: today or earlier (owner, 2026-11-14) — and, with a bank
  // answer, no later than the reading.
  const dateError = !day ? "validation.dateRequired" : (happenedDayError(date) ?? (readingDay && day > readingDay ? "incomes.arrived.afterReading" : undefined));

  // The fields first; the check after; the write only from the check.
  const submit = () => {
    setTouched(true);
    if (amountError || dateError || !day || placeMissing) return;
    if (!reviewing) {
      setReviewing(true);
      return;
    }
    onConfirm(chosen, {
      amount: baseCurrency === displayCurrency ? typed : convertToBase(typed),
      date: day,
      categoryId: category?.id ?? income.categoryId ?? "",
      accountId: place || undefined,
      inReading: !!readingAt && isOnReadingDay(day, readingAt),
    });
  };

  const range = expected.recent.length > 1 ? { min: Math.min(...expected.recent), max: Math.max(...expected.recent) } : undefined;
  // What was typed, in the display currency as typed — not converted again.
  const display = Number.isFinite(typed) && typed > 0 ? format(typed, displayCurrency) : "";

  return (
    <Modal {...FORM_MODAL} isOpen toggle={onClose} centered>
      {/* Money arriving: the green tone on the HEADER (rule 15a). */}
      <ModalHeader className={moneyToneHead("income")} toggle={onClose}>
        <span className="d-block">{income.name}</span>
        {/* On the tone band the subtitle is the body ink at a lighter weight:
            no band carries the secondary ink at 8:1 (contrast.test.ts). */}
        <span className="d-block fw-normal" style={{ fontSize: "var(--fs-text)" }}>
          {chosen.undated
            ? t("incomes.arrived.subtitleUndated", { month: f.monthName(chosen.date) })
            : t("incomes.arrived.subtitle", { month: f.monthName(chosen.date), date: f.weekdayDate.format(chosen.expectedDate) })}
        </span>
      </ModalHeader>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        {reviewing && day ? (
          <ModalBody>
            <div className="fw-semibold mb-2" style={{ fontSize: "var(--fs-lead)" }}>
              {t("incomes.arrived.reviewTitle")}
            </div>
            <div className={styles.readCard}>
              {[
                ...(accounts.length > 0 ? [{ label: t("incomes.arrived.where"), value: accounts.find((a) => a.id === place)?.name ?? t("incomes.card.noAccount") }] : []),
                { label: t("incomes.arrived.amount"), value: display },
                { label: t("incomes.arrived.when"), value: f.weekdayDate.format(day) },
                {
                  label: income.frequency === "monthly" ? t("incomes.arrived.forMonth") : t("incomes.arrived.forTime"),
                  value: income.frequency === "monthly" ? `${f.monthName(chosen.date)} ${chosen.date.getFullYear()}` : f.dayMonth.format(chosen.date),
                },
                { label: t("common.category"), value: category ? categoryLabel(category.name, t) : t("incomes.arrived.noCategory") },
              ].map((row) => (
                <div key={row.label} className={styles.readRow}>
                  <span className={styles.readLabel}>{row.label}</span>
                  <span className={styles.readValue}>{row.value}</span>
                </div>
              ))}
            </div>
            {/* A figure other than the usual is the one worth a second look. */}
            {Math.abs(convert(chosen.expected) - typed) >= 0.01 && (
              <p className="mb-0 mt-2" style={{ fontSize: "var(--fs-text)", color: "var(--color-goal-text)" }}>
                {t("incomes.arrived.differs", { amount: format(chosen.expected) })}
              </p>
            )}
            <p className="text-body-secondary mb-0 mt-2" style={{ fontSize: "var(--fs-small)" }}>
              {t("incomes.arrived.reviewNote")}
            </p>
          </ModalBody>
        ) : (
        <ModalBody>
          {/* WHERE before HOW MUCH (owner, 2026-11-12): the account it came into, then the amount. */}
          {accounts.length > 0 && (
            <FormGroup>
              <Label className="small fw-medium d-block">
                {t("incomes.arrived.where")}
                <RequiredMark />
              </Label>
              <div className={segmented.group} role="radiogroup" aria-label={t("incomes.arrived.where")} aria-required>
                {accounts.map((account) => (
                  <button
                    key={account.id}
                    type="button"
                    role="radio"
                    aria-checked={place === account.id}
                    className={`${segmented.item} d-inline-flex align-items-center gap-1 ${place === account.id ? segmented.active : ""}`}
                    onClick={() => setAccountId(account.id)}
                  >
                    {account.kind === "cash" && <CashIcon />}
                    {account.name}
                  </button>
                ))}
              </div>
              {touched && placeMissing && <div className="invalid-feedback d-block">{t("accounts.pickRequiredIn")}</div>}
            </FormGroup>
          )}

          <FormGroup>
            <Label for="arrived-amount" className="small fw-medium">
              {t("incomes.arrived.amount")}
              <RequiredMark />
            </Label>
            <MoneyInput
              id="arrived-amount"
              required
              inputClassName={styles.amountInput}
              autoFocus={!!income.variable}
              value={amount}
              onChange={setAmount}
              invalid={touched && !!amountError}
            >
              <FormFeedback>{amountError && t(amountError)}</FormFeedback>
            </MoneyInput>
            {income.variable && (
              <div className="text-body-secondary mt-1" style={{ fontSize: "var(--fs-small)" }}>
                {expected.estimated
                  ? t("incomes.arrived.estimateHint", { amount: format(expected.amount) })
                  : range
                    ? t("incomes.arrived.meanRangeHint", { amount: format(expected.amount), min: format(range.min), max: format(range.max) })
                    : t("incomes.arrived.meanHint", { amount: format(expected.amount) })}
              </div>
            )}
          </FormGroup>

          <FormGroup>
            <Label for="arrived-date" className="small fw-medium">
              {t("incomes.arrived.when")}
              <RequiredMark />
            </Label>
            <DateField id="arrived-date" happened value={date} onChange={setDate} maxDate={readingDay} invalid={touched && !!dateError} />
            {touched && dateError && <div className="invalid-feedback d-block">{t(dateError)}</div>}
          </FormGroup>

          {choices.length > 1 && (
            <FormGroup className="mb-0">
              <Label className="small fw-medium d-block">{income.frequency === "monthly" ? t("incomes.arrived.forMonth") : t("incomes.arrived.forTime")}</Label>
              <div className={`${segmented.group} ${segmented.even}`} role="radiogroup" aria-label={t("incomes.arrived.forMonth")}>
                {choices.map((choice) => {
                  const disabled = !choice.status || (choice.key !== status.key && isSettled(choice.status));
                  return (
                    <button
                      key={choice.key}
                      type="button"
                      role="radio"
                      aria-checked={chosenKey === choice.key}
                      disabled={disabled}
                      className={`${segmented.item} ${chosenKey === choice.key ? segmented.active : ""}`}
                      onClick={() => setChosenKey(choice.key)}
                    >
                      {choice.label}
                      {choice.note ? ` · ${choice.note}` : ""}
                    </button>
                  );
                })}
              </div>
            </FormGroup>
          )}

          {readingAt && (
            <Alert color="info" className="py-2 mt-3 mb-0" style={{ fontSize: "var(--fs-small)" }}>
              {t("incomes.arrived.bankNote", { date: f.weekdayDate.format(readingAt), amount: display || format(status.expected) })}
            </Alert>
          )}

          <p className="text-body-secondary mb-0 mt-3" style={{ fontSize: "var(--fs-small)" }}>
            {t("incomes.arrived.willLog", { category: category ? categoryLabel(category.name, t) : t("incomes.arrived.noCategory") })}
          </p>
        </ModalBody>
        )}
        {/* Ακύρωση / Πίσω on the left, the way forward on the right; a delete would go
            first on the left with the rule between them (rule 15b, `DialogFooter`). */}
        <DialogFooter
          back={
            reviewing ? (
              <ActionButton intent="back" type="button" onClick={() => setReviewing(false)}>
                ‹ {t("incomes.arrived.change")}
              </ActionButton>
            ) : (
              <ActionButton intent="cancel" type="button" onClick={onClose}>
                {t("common.cancel")}
              </ActionButton>
            )
          }
        >
          {reviewing ? (
            <ActionButton intent="confirm" type="submit">
              <FiCheck className="me-1" aria-hidden />
              {display ? t("incomes.arrived.submit", { amount: display }) : t("incomes.arrived.submitPlain")}
            </ActionButton>
          ) : (
            <ActionButton intent="next" type="submit">
              {t("common.next")} ›
            </ActionButton>
          )}
        </DialogFooter>
      </form>
    </Modal>
  );
}

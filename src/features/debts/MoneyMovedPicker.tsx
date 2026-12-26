import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import AccountPicker from "../accounts/AccountPicker";
import { useAccountList } from "../accounts/useMoneyAccounts";
import { YesNoChoice } from "../../shared/components/YesNoChoice";
import { RequiredMark } from "../../shared/components/RequiredMark";
import type { Transaction } from "../../shared/types/IndexTypes";

/**
 * Did money change hands, and through which card? A debt can have none (a dinner someone paid, a loan settled in kind), and a card
 * forced on it would get money it never received. `undefined`: «Όχι», only the debt is written (`debtCashRecords`). `""`: «Ναι»,
 * no card chosen yet. `null`: not answered. The last two are never saved; `invalid` then asks.
 */
export function MoneyMovedPicker({
  value,
  onChange,
  income,
  toGoal,
  hideQuestion = false,
  invalid = false,
  replaces,
}: {
  value: string | undefined | null;
  onChange: (next: string | undefined) => void;
  income: boolean;
  /** Money borrowed that went straight to a goal — offered only where a new debt is being written. */
  toGoal?: ReactNode;
  /** The surrounding step already asks the question as its title. */
  hideQuestion?: boolean;
  /** The step was left unanswered, or on «Ναι» without a card: say so. */
  invalid?: boolean;
  /** A correction: the record as it stands (`AccountPicker`). */
  replaces?: Pick<Transaction, "accountId">;
}) {
  const { t } = useTranslation();
  const answered = value !== null;
  const moved = typeof value === "string";
  const hasPlaces = useAccountList().length > 0;
  const side = income ? "In" : "Out";

  const choice = (
    <YesNoChoice
      required
      question={t(`debts.moneyMoved${side}`)}
      hideQuestion={hideQuestion}
      className=""
      value={answered ? moved : undefined}
      // Choosing "yes" again keeps the card already picked.
      onChange={(yes) => onChange(yes ? (typeof value === "string" ? value : "") : undefined)}
      yesLabel={t(`debts.moneyMovedYes${side}`)}
      noLabel={t(`debts.moneyMovedNo${side}`)}
      yesHint={t("debts.moneyMovedYesHint")}
      noHint={t(`debts.noMoneyHint${side}`)}
      whenNo={toGoal ?? undefined}
    >
      {hasPlaces && (
        <p className="fw-semibold mb-2" style={{ fontSize: "var(--fs-text)" }}>
          {t(income ? "accounts.askIn" : "accounts.askOut")}
          <RequiredMark />
        </p>
      )}
      <AccountPicker value={value ?? ""} onChoose={onChange} income={income} invalid={invalid && moved} replaces={replaces} />
    </YesNoChoice>
  );
  return answered || !invalid ? choice : (
    <>
      {choice}
      <div className="invalid-feedback d-block mt-2">{t("debts.addWizard.answerNeeded")}</div>
    </>
  );
}

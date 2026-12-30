import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useCurrencyConverter } from "../../shared/hooks/useCurrencyConverter";
import type { Transaction } from "../../shared/types/IndexTypes";
import { ofDeletedCard } from "../../shared/utils/balance";
import { useMoneyAccounts } from "./useMoneyAccounts";
import { chosenAccount, expectedByAccount, orderByFree, type FreeMoney } from "./accountsUtils";
import { accountFinishes } from "./accountTones";
import { BankCard } from "./BankCard";
import { EmptyCardsLine } from "./EmptyCardsLine";
import { useEmptyCards } from "./useEmptyCards";
import styles from "./css/BankCard.module.css";

/**
 * Which card paid, or which account the money went into. Required, and nothing starts chosen unless there is only one place
 * (`chosenAccount`); a deleted card's id shows none chosen, and a line says the record stays so. Each shows what it holds now,
 * as on Banks & cash; where money leaves an empty one is grey (`useEmptyCards`).
 */
export default function AccountPicker({
  value,
  onChoose,
  income,
  invalid = false,
  free,
  replaces,
  leaves = !income,
}: {
  value: string;
  onChoose: (id: string) => void;
  income: boolean;
  /** The user tried to move on without choosing: say so. */
  invalid?: boolean;
  /** Show and order by free money (see above). Other forms leave it out and keep their order. */
  free?: { amounts: Record<string, FreeMoney>; need: number };
  /** A correction: the record as it stands. */
  replaces?: Pick<Transaction, "accountId">;
  /** False where money neither comes in nor goes out (goal money that stays in the card), or left on a day already counted. */
  leaves?: boolean;
}) {
  const { t } = useTranslation();
  const { format: formatCurrency } = useCurrencyConverter();
  const { accounts, latest, transactions } = useMoneyAccounts();
  const holds = useMemo(() => expectedByAccount(accounts, latest, transactions), [accounts, latest, transactions]);
  const deleted = ofDeletedCard({ accountId: value }, new Set(accounts.map((a) => a.id)));
  const chosen = deleted ? "" : chosenAccount(accounts, value);
  const shows = useMemo(() => (free ? Object.fromEntries(Object.entries(free.amounts).map(([id, m]) => [id, m.free])) : holds), [free, holds]);
  const empty = useEmptyCards({ leaves, chosen, replaces, holds: shows });
  if (accounts.length === 0) return null;

  const finishes = accountFinishes(accounts);
  const cash = accounts.filter((a) => a.kind === "cash");
  const cards = accounts.filter((a) => a.kind === "bank");
  const missing = invalid && !chosen;

  const card = (account: (typeof accounts)[number], compact: boolean) => {
    const known = free?.amounts[account.id];
    const short = !!known && free!.need > 0 && known.free + 0.005 < free!.need;
    const shown = free ? (known ? Math.max(known.free, 0) : undefined) : holds[account.id];
    const shut = empty.shut(account.id);
    const note = short ? t("accounts.freeShort") : free && !known ? t("accounts.freeUnknown") : undefined;
    // What the line above the cards says to the eye, each card says to a screen reader.
    const heard = note ?? (known ? t("accounts.freeLabel") : "");
    return (
      <BankCard
        key={account.id}
        name={account.name}
        kind={account.kind}
        finish={finishes[account.id]}
        amount={shown !== undefined ? formatCurrency(shown) : undefined}
        note={note}
        selected={chosen === account.id}
        compact={compact}
        onClick={() => onChoose(account.id)}
        disabled={shut}
        label={shown !== undefined ? `${account.name}, ${formatCurrency(shown)}${heard ? ` ${heard}` : ""}` : account.name}
      />
    );
  };

  return (
    <div role="group" aria-label={t(income ? "accounts.pickInto" : "accounts.pickFrom")} aria-invalid={missing || undefined}>
      {deleted && <p className="small text-body-secondary mb-2">{t("accounts.keepsDeleted")}</p>}
      {free && Object.keys(free.amounts).length > 0 && <p className="small text-body-secondary mb-2">{t("accounts.freeLine")}</p>}
      {free && <div className={`${styles.grid} ${styles.compactGrid}`}>{orderByFree(accounts, free.amounts).map((account) => card(account, true))}</div>}

      {!free && cash.length > 0 && <div className={styles.grid}>{cash.map((account) => card(account, false))}</div>}

      {!free && cards.length > 0 && (
        <>
          {cash.length > 0 && (
            <div className={styles.divider}>
              <span>{t("accounts.cardsDivider")}</span>
            </div>
          )}
          <div className={`${styles.grid} ${styles.compactGrid}`}>{cards.map((account) => card(account, true))}</div>
        </>
      )}

      <EmptyCardsLine empty={empty} fixed={!!free} />

      {missing && (
        <div className="invalid-feedback d-block mt-2" role="alert">
          {t(income ? "accounts.pickRequiredIn" : "accounts.pickRequiredOut")}
        </div>
      )}
    </div>
  );
}

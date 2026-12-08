import { useTranslation } from "react-i18next";
import { type SpendVerdict } from "./accountsUtils";
import { useCurrencyConverter } from "../../shared/hooks/useCurrencyConverter";

/**
 * What the reader is told when money would take an account below zero
 * (`useSpendCheck`, rule 22). It sits under the AMOUNT, which is where the
 * check belongs — the card was picked a step earlier.
 *
 * Two voices for the same refusal: cash that is not in the pocket cannot be
 * spent at all, while a card more often means our balance is behind — so that
 * message points at the balance update instead of calling him wrong. A third
 * for a card past its limit. A card that may go below zero and will (R16)
 * gets a plain note, not an error: it is saved.
 */
export function SpendNote({ check, className = "" }: { check: SpendVerdict; className?: string }) {
  const { t } = useTranslation();
  const { format } = useCurrencyConverter();
  if (check.kind === "ok") return null;
  const limit = check.limit !== undefined ? `−${format(check.limit)}` : undefined;
  if (check.kind === "below") {
    const goesTo = `−${format(Math.abs(check.goesTo))}`;
    return <div className={`form-text ${className}`}>{t(limit ? "accounts.spendBelowLimit" : "accounts.spendBelow", { goesTo, limit })}</div>;
  }
  const values = { holds: format(check.holds), short: format(check.short), limit };
  const key = check.on === "cash" ? "accounts.spendRefuse" : check.on === "limit" ? "accounts.spendRefuseLimit" : "accounts.spendRefuseCard";
  return <div className={`invalid-feedback d-block ${className}`}>{t(key, values)}</div>;
}

export default SpendNote;

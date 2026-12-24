import { useTranslation } from "react-i18next";
import { type BalanceFix as Fix, type SpendVerdict } from "./accountsUtils";
import { BalanceFix } from "./BalanceFix";
import { useCurrencyConverter } from "../../shared/hooks/useCurrencyConverter";

/**
 * What the reader is told when money would take an account below zero
 * (`useSpendCheck`, rule 22). It sits under the AMOUNT, which is where the
 * check belongs — the card was picked a step earlier.
 *
 * Two voices for the same refusal: cash that is not in the pocket cannot be
 * spent at all, while a card more often means our balance is behind. Either way
 * the balance can be updated from right here (`BalanceFix`), unless the check
 * gives no `fix` — then the card's message says to do it first. A third
 * for a card past its limit. A card that may go below zero and will (R16)
 * gets a plain note, not an error: it is saved.
 */
export function SpendNote({ check, className = "" }: { check: SpendVerdict & { fix?: Fix }; className?: string }) {
  const { t } = useTranslation();
  const { format } = useCurrencyConverter();
  if (check.kind === "ok") return null;
  const limit = check.limit !== undefined ? `−${format(check.limit)}` : undefined;
  if (check.kind === "below") {
    const goesTo = `−${format(Math.abs(check.goesTo))}`;
    return <div className={`form-text ${className}`}>{t(limit ? "accounts.spendBelowLimit" : "accounts.spendBelow", { goesTo, limit })}</div>;
  }
  const values = { holds: format(check.holds), short: format(check.short), limit };
  const key = check.on === "cash" ? "accounts.spendRefuse" : check.on === "limit" ? "accounts.spendRefuseLimit" : check.fix ? "accounts.spendRefuseCardFix" : "accounts.spendRefuseCard";
  return (
    <div className={className}>
      <div className="invalid-feedback d-block">{t(key, values)}</div>
      {check.fix && <BalanceFix fix={check.fix} />}
    </div>
  );
}

export default SpendNote;

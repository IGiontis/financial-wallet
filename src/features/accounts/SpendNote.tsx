import { useTranslation } from "react-i18next";
import { type BalanceWay, type SpendVerdict } from "./accountsUtils";
import { SpendRefusal } from "./SpendRefusal";
import { useCurrencyConverter } from "../../shared/hooks/useCurrencyConverter";

/**
 * What the reader is told when money would take an account below zero
 * (`useSpendCheck`, rule 22). It sits under the AMOUNT, which is where the
 * check belongs — the card was picked a step earlier.
 *
 * Cash that is not in the pocket cannot be spent, while a card more often means
 * our balance is behind; a card can also be past its limit. All three bring the
 * way to the page where the balance is updated (`SpendRefusal`). A card that may
 * go below zero and will (R16) gets a plain note, not an error: it is saved.
 */
export function SpendNote({ check, onLeave, className = "" }: { check: SpendVerdict & { way?: BalanceWay }; /** Closes the dialog the form is in, on the way to the balance. */ onLeave?: () => void; className?: string }) {
  const { t } = useTranslation();
  const { format } = useCurrencyConverter();
  if (check.kind === "ok") return null;
  const limit = check.limit !== undefined ? `−${format(check.limit)}` : undefined;
  if (check.kind === "below") {
    const goesTo = `−${format(Math.abs(check.goesTo))}`;
    return <div className={`form-text ${className}`}>{t(limit ? "accounts.spendBelowLimit" : "accounts.spendBelow", { goesTo, limit })}</div>;
  }
  if (!check.way) return null;
  const key = check.on === "cash" ? "accounts.spendRefuse" : check.on === "limit" ? "accounts.spendRefuseLimit" : "accounts.spendRefuseCard";
  return (
    <SpendRefusal way={check.way} onLeave={onLeave} className={className}>
      {t(key, { holds: format(check.holds), short: format(check.short), limit })}
    </SpendRefusal>
  );
}

export default SpendNote;

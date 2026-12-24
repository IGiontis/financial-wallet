import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ActionButton } from "../../shared/buttons";
import type { BalanceWay } from "./accountsUtils";
import wiz from "../../shared/css/Wizard.module.css";
import styles from "./css/SpendRefusal.module.css";

/**
 * Why the amount is refused, with the way to where the account's balance is
 * updated («Τράπεζες & μετρητά», its update open on this account). It asks
 * before it goes: the form is left, and nothing typed in it is kept.
 */
export function SpendRefusal({ way, onLeave, children, className = "" }: { way: BalanceWay; /** Closes the dialog the form is in. */ onLeave?: () => void; children: ReactNode; className?: string }) {
  const { t } = useTranslation();
  const [asked, setAsked] = useState(false);
  return (
    <div className={className}>
      <div className={styles.box}>
        <div role="alert">{children}</div>
        <ActionButton intent="link" size="sm" type="button" className={styles.go} aria-expanded={asked} onClick={() => setAsked(true)}>
          {t(way.cash ? "accounts.way.goCash" : "accounts.way.goCard")} <span aria-hidden>›</span>
        </ActionButton>
      </div>
      {asked && (
        <div className={`${wiz.wizNote} mt-2`} role="group" aria-label={t("accounts.way.ask")}>
          {t("accounts.way.ask")}
          <div className="d-flex flex-wrap gap-2 mt-2">
            <ActionButton intent="cancel" size="sm" type="button" autoFocus onClick={() => setAsked(false)}>
              {t("accounts.way.stay")}
            </ActionButton>
            <ActionButton intent="confirm" size="sm" tag={Link} to="/accounts" state={{ account: way.accountId, leaves: way.leaves > 0 ? String(way.leaves) : undefined }} onClick={onLeave}>
              {t(way.cash ? "accounts.way.toCash" : "accounts.way.toCard")}
            </ActionButton>
          </div>
        </div>
      )}
    </div>
  );
}

export default SpendRefusal;

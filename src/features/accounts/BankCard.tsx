import type { ReactNode } from "react";
import { FiCheck } from "react-icons/fi";
import { CARD_FINISH, type CardColor } from "./accountTones";
import { useCurrencyConverter } from "../../shared/hooks/useCurrencyConverter";
import { currencySymbol } from "../../shared/utils/currency";
import styles from "./css/BankCard.module.css";
import { RollingFigure } from "../../shared/motion/RollingFigure";

/**
 * One account, drawn small and plain: a card for a bank, a wallet for cash.
 *
 * The same drawing on the Banks & cash page and in the step of the transaction
 * form that asks where the money came from, so the card you pick is the card
 * you see your balance on.
 */
export function BankCard({
  name,
  kind,
  finish,
  amount,
  note,
  badge,
  selected,
  compact,
  onClick,
  disabled,
  label,
  className = "",
  children,
}: {
  name: string;
  kind: "bank" | "cash";
  finish: CardColor | "cash";
  amount?: string;
  note?: string;
  badge?: string;
  selected?: boolean;
  /** Name and balance only, no chip: smaller still, for a row of several. */
  compact?: boolean;
  onClick?: () => void;
  /** Grey, and not to be pressed: nothing can leave it (`useEmptyCards`). */
  disabled?: boolean;
  /** For a screen reader, when the card is a button. */
  label?: string;
  /** Laid over the card — a delete button in edit mode. */
  children?: ReactNode;
  /** Added to the card's own (the saved flash, `useSavedFlash(…, "card")`). */
  className?: string;
}) {
  const Tag = onClick ? "button" : "div";
  // The note's sign is the user's own money: «$» for dollars, «£» for pounds.
  const sign = currencySymbol(useCurrencyConverter().displayCurrency);
  const top = (
    <span className={styles.top}>
      <span className={styles.name}>{name}</span>
      {badge && <span className={styles.badge}>{badge}</span>}
    </span>
  );
  const bottom = (
    <span className={styles.bottom}>
      <span className={styles.amount}><RollingFigure>{amount}</RollingFigure></span>
      {note && <span className={styles.note}>{note}</span>}
    </span>
  );
  return (
    <Tag
      {...(onClick ? { type: "button" as const, onClick, disabled, "aria-pressed": selected, "aria-label": label } : {})}
      className={`${styles.card} ${disabled ? styles.shut : ""} ${kind === "cash" ? styles.cash : ""} ${selected ? styles.selected : ""} ${compact ? styles.compact : ""} ${className}`}
      style={kind === "cash" ? undefined : { ["--card" as string]: CARD_FINISH[finish].background }}
    >
      {kind === "cash" ? (
        // A wallet: the notes (drawn by the stylesheet) out of its top, the
        // currency's sign on the front one, the name and balance on the leather.
        <>
          <span className={styles.seal} aria-hidden>
            {sign}
          </span>
          <span className={styles.pocket}>
            <span className={styles.strap} aria-hidden />
            {top}
            {bottom}
          </span>
        </>
      ) : (
        <>
          {top}
          {!compact && <span className={styles.chip} aria-hidden />}
          {bottom}
        </>
      )}
      {selected && (
        <span className={styles.check} aria-hidden>
          <FiCheck size={13} strokeWidth={3} />
        </span>
      )}
      {children}
    </Tag>
  );
}

/** "No particular card": the empty choice, drawn as the outline of a card. A picture only, without `onClick`. */
export function NoCard({ title, hint, selected, compact, onClick }: { title: string; hint?: string; selected?: boolean; compact?: boolean; onClick?: () => void }) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag
      {...(onClick ? { type: "button" as const, onClick, "aria-pressed": selected } : {})}
      className={`${styles.card} ${styles.none} ${selected ? styles.selected : ""} ${compact ? styles.compact : ""}`}
    >
      <span className={styles.name}>{title}</span>
      {hint && <span className={styles.noneHint}>{hint}</span>}
      {selected && (
        <span className={styles.check} aria-hidden>
          <FiCheck size={13} strokeWidth={3} />
        </span>
      )}
    </Tag>
  );
}

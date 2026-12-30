import { useId, type ReactNode } from "react";
import { Spinner } from "reactstrap";
import { useTranslation } from "react-i18next";
import { FiChevronDown, FiChevronRight } from "react-icons/fi";
import styles from "../css/ActionList.module.css";

/**
 * What can be done to a record beyond its window's one or two main buttons: rows in one bordered list (`ActionRow`).
 * Delete comes last, as `<DeleteButton row />`.
 */
export function ActionList({ label, className, children }: { /** Its name for a screen reader; «Ενέργειες» unless told otherwise. */ label?: string; className?: string; children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <div role="group" aria-label={label ?? t("common.actions")} className={`${styles.list} ${className ?? ""}`}>
      {children}
    </div>
  );
}

export interface ActionRowProps {
  icon: ReactNode;
  label: string;
  /** What it does, in a few words. */
  line?: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  /** Why it is disabled: said in the row, in place of `line`. */
  reason?: string;
  /** An online-only action on its way: locked, a spinner for the icon, `busyLabel` for the word. */
  busy?: boolean;
  busyLabel?: string;
  /** Red, with no «›»: `DeleteButton`'s own row. */
  danger?: boolean;
  /** A row that opens a field under itself: whether it is open, and the field as `children`. */
  expanded?: boolean;
  /** A mark in place of the «›»: what the press does, when it opens nothing. */
  end?: ReactNode;
  /** A fuller name for a screen reader. */
  ariaLabel?: string;
  children?: ReactNode;
}

export function ActionRow({ icon, label, line, onClick, disabled = false, reason, busy = false, busyLabel, danger = false, expanded, end, ariaLabel, children }: ActionRowProps) {
  const id = useId();
  const locked = disabled || busy;
  const said = locked && reason ? reason : line;
  const Chevron = expanded ? FiChevronDown : FiChevronRight;
  return (
    <>
      <button
        type="button"
        className={`${styles.row} ${danger ? styles.danger : ""}`}
        onClick={onClick}
        disabled={locked}
        aria-busy={busy || undefined}
        aria-expanded={expanded}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabel ? undefined : `${id}-word`}
        aria-describedby={said ? `${id}-line` : undefined}
      >
        <span className={styles.icon} aria-hidden>
          {busy ? <Spinner size="sm" /> : icon}
        </span>
        <span className={styles.text}>
          <span id={`${id}-word`} className={styles.word}>
            {busy ? (busyLabel ?? label) : label}
          </span>
          {said && (
            <span id={`${id}-line`} className={styles.line}>
              {said}
            </span>
          )}
        </span>
        {!danger && (
          <span className={styles.chevron} aria-hidden>
            {end ?? <Chevron size={18} />}
          </span>
        )}
      </button>
      {expanded && <div className={styles.panel}>{children}</div>}
    </>
  );
}

import type { ReactNode } from "react";
import { Button, Spinner, type ButtonProps } from "reactstrap";
import { useTranslation } from "react-i18next";
import styles from "./ActionButton.module.css";

/**
 * What a button DOES; the look follows from it, the same on every page (R21.2, the kit sheet approved 2026-12-20).
 * save · next · confirm · add — the brand, filled; cancel · back · edit · secondary — outlined; danger — outlined red
 * (a delete that asks first is `DeleteButton`); link — a word-only action.
 */
export type ButtonIntent = "save" | "next" | "confirm" | "add" | "cancel" | "back" | "edit" | "secondary" | "danger" | "link";

const LOOK: Record<ButtonIntent, { color: string; outline?: boolean }> = {
  save: { color: "primary" },
  next: { color: "primary" },
  confirm: { color: "primary" },
  add: { color: "primary" },
  cancel: { color: "secondary", outline: true },
  back: { color: "secondary", outline: true },
  edit: { color: "secondary", outline: true },
  secondary: { color: "secondary", outline: true },
  danger: { color: "danger", outline: true },
  link: { color: "link" },
};

/** The word a working button says while it waits, by what it does. */
const BUSY_WORD: Partial<Record<ButtonIntent, string>> = { save: "common.saving", confirm: "common.saving", danger: "common.deleting" };

export interface ActionButtonProps extends Omit<ButtonProps, "color" | "outline" | "size"> {
  intent: ButtonIntent;
  size?: "sm" | "md" | "lg";
  /** Running: locked, a spinner and the working word, its width held so nothing jumps. */
  busy?: boolean;
  /** The working word, when the intent's own is not right. */
  busyLabel?: string;
  /** Only an icon: then `aria-label` names it. */
  iconOnly?: boolean;
  children?: ReactNode;
}

export function ActionButton({ intent, size = "md", busy = false, busyLabel, iconOnly = false, disabled, className, children, ...rest }: ActionButtonProps) {
  const { t } = useTranslation();
  const look = LOOK[intent];
  const working = busyLabel ?? (BUSY_WORD[intent] ? t(BUSY_WORD[intent]!) : undefined);
  return (
    <Button
      {...rest}
      color={look.color}
      outline={look.outline}
      size={size === "md" ? undefined : size}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      data-intent={intent}
      className={[styles.button, iconOnly ? styles.iconOnly : "", className ?? ""].filter(Boolean).join(" ")}
    >
      {/* Both faces share one cell, so the button is as wide as the wider and never jumps. */}
      <span className={styles.faces}>
        <span className={busy ? styles.hidden : styles.face}>{children}</span>
        {busy && (
          <span className={styles.face}>
            <Spinner size="sm" aria-hidden />
            {!iconOnly && working}
          </span>
        )}
      </span>
    </Button>
  );
}

export default ActionButton;

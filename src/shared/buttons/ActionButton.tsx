import type { ReactNode } from "react";
import { Button, Spinner, type ButtonProps } from "reactstrap";
import { useTranslation } from "react-i18next";
import { showWhatIsWrong } from "../motion/wrongField";
import styles from "./ActionButton.module.css";

/**
 * What a button DOES; the look follows from it, the same on every page.
 * save · next · confirm · add — the brand, filled; accent — the brand, outlined; cancel · back · edit · secondary — outlined;
 * spend — outlined in the expense colour (money going out for good); quiet — a dashed outline, for what is only read;
 * danger — outlined red (a delete that asks first is `DeleteButton`); destroy — filled red, the «yes, delete» inside a
 * question; warning — outlined amber; caution — filled amber; plain — the light grey of a pager or a row's icon;
 * link — a word-only action. Any outlined one is dashed with `dashed`.
 */
export type ButtonIntent = "save" | "next" | "confirm" | "add" | "accent" | "cancel" | "back" | "edit" | "secondary" | "spend" | "quiet" | "danger" | "destroy" | "warning" | "caution" | "plain" | "link";

const LOOK: Record<ButtonIntent, { color: string; outline?: boolean }> = {
  save: { color: "primary" },
  next: { color: "primary" },
  confirm: { color: "primary" },
  add: { color: "primary" },
  accent: { color: "primary", outline: true },
  cancel: { color: "secondary", outline: true },
  back: { color: "secondary", outline: true },
  edit: { color: "secondary", outline: true },
  secondary: { color: "secondary", outline: true },
  spend: { color: "danger", outline: true },
  quiet: { color: "secondary", outline: true },
  danger: { color: "danger", outline: true },
  destroy: { color: "danger" },
  warning: { color: "warning", outline: true },
  caution: { color: "warning" },
  plain: { color: "light" },
  link: { color: "link" },
};

/** The ones that finish a form or move it on: refused, they show the field that is wrong. */
const FORWARD: ReadonlySet<ButtonIntent> = new Set(["save", "next", "confirm", "destroy"]);

/** The word a working button says while it waits, by what it does. */
const BUSY_WORD: Partial<Record<ButtonIntent, string>> = { save: "common.saving", confirm: "common.saving", danger: "common.deleting", destroy: "common.deleting" };

export interface ActionButtonProps extends Omit<ButtonProps, "color" | "outline" | "size"> {
  intent: ButtonIntent;
  size?: "sm" | "md" | "lg";
  /** Running: locked, a spinner and the working word, its width held so nothing jumps. */
  busy?: boolean;
  /** The working word, when the intent's own is not right. */
  busyLabel?: string;
  /** A dashed outline in the intent's own colour; `quiet` always has it. A filled button has none. */
  dashed?: boolean;
  /** Only an icon: then `aria-label` names it. */
  iconOnly?: boolean;
  children?: ReactNode;
}

export function ActionButton({ intent, size = "md", busy = false, busyLabel, iconOnly = false, dashed = false, disabled, className, children, onClick, ...rest }: ActionButtonProps) {
  const { t } = useTranslation();
  const look = LOOK[intent];
  const working = busyLabel ?? (BUSY_WORD[intent] ? t(BUSY_WORD[intent]!) : undefined);
  return (
    <Button
      {...rest}
      onClick={(e) => {
        onClick?.(e);
        if (FORWARD.has(intent)) showWhatIsWrong(e.currentTarget);
      }}
      color={look.color}
      outline={look.outline}
      size={size === "md" ? undefined : size}
      disabled={disabled || busy}
      // A page that runs the work itself may say so with its own aria-busy.
      aria-busy={busy || rest["aria-busy"] || undefined}
      data-intent={intent}
      className={[styles.button, iconOnly ? styles.iconOnly : "", look.outline && (dashed || intent === "quiet") ? styles.dashed : "", className ?? ""].filter(Boolean).join(" ")}
    >
      {/* Both faces share one cell, so the button is as wide as the wider and never jumps. */}
      <span className={styles.faces}>
        <span className={busy ? styles.hidden : styles.face}>{children}</span>
        {busy && (
          <span className={styles.working}>
            <Spinner size="sm" aria-hidden />
            {!iconOnly && working}
          </span>
        )}
      </span>
    </Button>
  );
}

export default ActionButton;

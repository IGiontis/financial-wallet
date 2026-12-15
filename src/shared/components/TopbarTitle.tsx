import { createContext, useContext, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useLocation } from "react-router-dom";
import { pageGroupFor } from "../utils/pageIcons";
import styles from "../css/PageHeader.module.css";

/**
 * The place in the top bar where the page's title is drawn (R72, owner's «Α»):
 * set by `MainLayout` for a signed-in user, absent in the demo (its bar is full)
 * and outside the layout — there the title stays in the page's band.
 */
export const TopbarTitleSlot = createContext<HTMLElement | null>(null);

/** Whether the page's title goes up to the top bar. */
export function useTopbarTitle(): boolean {
  return useContext(TopbarTitleSlot) !== null;
}

/**
 * The page's title in the top bar: a «live» dot in the group's colour, then the words. The `h1` stays
 * in the band for screen readers, so this copy is hidden from them.
 */
export function TopbarTitle({ title }: { title: ReactNode }) {
  const slot = useContext(TopbarTitleSlot);
  const group = pageGroupFor(useLocation().pathname);
  if (!slot) return null;
  return createPortal(
    <span className={styles.barTitle} aria-hidden>
      <span className={styles.liveDot} style={{ "--dot": group ? `var(--nav-group-${group})` : "var(--shell-accent)" } as CSSProperties} />
      <span>{title}</span>
    </span>,
    slot,
  );
}

import type { CSSProperties, ReactNode } from "react";
import { Link, useInRouterContext, useLocation } from "react-router-dom";
import { pageGroupFor, pageIconFor } from "../utils/pageIcons";
import { useDataReady } from "../hooks/useDataReady";
import { FiChevronLeft, FiPlusCircle } from "react-icons/fi";
import { useTranslation } from "react-i18next";
import { AddButton } from "./AddButton";
import { TopbarTitle, useTopbarTitle } from "./TopbarTitle";
import styles from "../css/PageHeader.module.css";
import tabStyles from "../css/PageTabs.module.css";

export interface PageHeaderProps {
  /** The page's name — the `h1`. It wraps; it is never cut short. */
  title: ReactNode;
  /** One line under it, saying what the page is for. */
  subtitle?: ReactNode;
  /**
   * The «+»'s words (aria/title) — the same ones the page gives `usePageAdd`,
   * so the floating «+» says the same thing. Given together with `onAdd`, the
   * square «+» shows at the band's left.
   */
  addLabel?: string;
  onAdd?: () => void;
  /** The «+» greyed out — offline, or nothing more can be added. */
  addDisabled?: boolean;
  /** The right-hand slot: the page's own buttons, a picker, a zoom. */
  actions?: ReactNode;
  /** A record page's way back — «‹ Πίσω» to this address (`.claude/rules/ui.md` 9). */
  backTo?: string;
  /** Other words for it, when «Πίσω» is not what it does. */
  backLabel?: string;
  /**
   * The page's ONE row of tabs or selectors — `PageTabs`, a `ViewSwitch`, a
   * `DensitySwitch`, a `GoalPickMenu` — at the band's foot, under the title.
   * `PageTabs` in here draws itself as the band's base (underlines on its
   * bottom edge); the others keep their own look.
   */
  children?: ReactNode;
  className?: string;
  /** The tabs already hold the page's «Νέα» (Transactions): no add button of the band's own. */
  addInTabs?: boolean;
}

/**
 * THE header of every page: one BAND on the page's surface, edge to edge and
 * flush against the top bar, holding the «+», the title, its one line, the
 * actions — and, at its foot, the page's one row of tabs or selectors.
 *
 * The owner picked the band on 2026-11-24 («option Β») over the soft card it
 * was from 2026-11-19 («option Α»): «να πιάνει από άκρη σε άκρη, κολλημένο με
 * το από πάνω». No radius, no shadow, no gap above it; the band's bottom edge
 * is its base, and the page's tabs sit on that edge as underlines
 * (`PageTabs`, through the band's context). Every page's top reads the same,
 * and a page's own header markup is a bug.
 *
 * Phone-first: the «+» keeps its 44px square and never shrinks, the title
 * takes the rest of the row and wraps (never truncates), and the actions drop
 * to a line of their own before anything is squeezed. At 320px nothing spills
 * out of the band.
 */
/** The square «+» wearing the icon of the section it is in (R18) and its menu group's colour (owner's «Β», 2026-12-10): found from the address, as the menu finds it. */
function PageAddButton({ label, onClick, disabled, small }: { label: string; onClick: () => void; disabled?: boolean; small?: boolean }) {
  // Shut until the account's data has come (R51): nothing to add to yet.
  const ready = useDataReady();
  const props = { label, onClick, disabled: disabled || !ready, small };
  return useInRouterContext() ? <RoutedAddButton {...props} /> : <AddButton {...props} />;
}

/** The slim band's add (R73): the «Νέα» pill of the tabs, in the page's group colour, with the page's own words. */
function PageAddPill({ label, onClick, disabled }: { label: string; onClick: () => void; disabled?: boolean }) {
  const ready = useDataReady();
  const group = pageGroupFor(useLocation().pathname);
  return (
    <button type="button" className={`${tabStyles.action} ${styles.slimAdd}`} style={{ "--pill-edge": group ? `var(--add-group-${group})` : "var(--brand)" } as CSSProperties} onClick={onClick} disabled={disabled || !ready}>
      <FiPlusCircle className={tabStyles.actionIcon} aria-hidden />
      {label}
    </button>
  );
}

/** The page's icon, still — what the band is about, beside its description (R73). */
function PageIcon() {
  const { pathname } = useLocation();
  const Icon = pageIconFor(pathname);
  const group = pageGroupFor(pathname);
  if (!Icon) return null;
  return (
    <span className={styles.slimIcon} style={{ "--g": group ? `var(--add-group-${group})` : "var(--brand)" } as CSSProperties} aria-hidden>
      <Icon />
    </span>
  );
}

function RoutedAddButton(props: { label: string; onClick: () => void; disabled?: boolean; small?: boolean }) {
  const { pathname } = useLocation();
  return <AddButton {...props} icon={pageIconFor(pathname)} group={pageGroupFor(pathname)} />;
}

export function PageHeader({ title, subtitle, addLabel, onAdd, addDisabled, actions, backTo, backLabel, children, className = "", addInTabs = false }: PageHeaderProps) {
  const { t } = useTranslation();
  // Signed in, the title is drawn in the top bar; the h1 stays on the page for screen readers.
  const inBar = useTopbarTitle();
  const back = backTo ? (
    <Link to={backTo} className={`btn btn-outline-secondary btn-sm d-inline-flex align-items-center gap-1 flex-shrink-0 text-nowrap ${styles.back}`}>
      <FiChevronLeft size={14} aria-hidden /> {backLabel ?? t("common.back")}
    </Link>
  ) : null;

  // Signed in (R73): the title is in the top bar, and the band is a slim one — the page's icon and its
  // short description left; right, the page's add (a «Νέα» pill) and the tabs. On a phone only the tabs
  // (the floating «+» adds); a page without them has no band there.
  if (inBar) {
    const add = onAdd && addLabel && !addInTabs ? <PageAddPill label={addLabel} onClick={onAdd} disabled={addDisabled} /> : null;
    const end = add || children || actions || back;
    return (
      <section className={`${styles.slim} ${children || actions || back ? "" : styles.slimNoTabs} ${className}`}>
        <h1 className="visually-hidden">{title}</h1>
        <div className={styles.slimStart}>
          <PageIcon />
          {subtitle && <p className={`small text-body-secondary mb-0 ${styles.slimText}`}>{subtitle}</p>}
        </div>
        {end && (
          <div className={styles.slimEnd}>
            {add}
            {actions}
            {back}
            {children}
          </div>
        )}
        <TopbarTitle title={title} />
      </section>
    );
  }

  return (
    <section className={`${styles.header} ${className}`}>
      <div className={styles.top}>
        {onAdd && addLabel && <PageAddButton label={addLabel} onClick={onAdd} disabled={addDisabled} />}
        <div className={styles.text}>
          <h1 className="h5 fw-semibold text-body-emphasis mb-0">{title}</h1>
          {subtitle && <p className="small text-body-secondary mb-0">{subtitle}</p>}
        </div>
        {(actions || back) && (
          <div className={styles.actions}>
            {actions}
            {back}
          </div>
        )}
      </div>
      {children && <div className={styles.controls}>{children}</div>}
    </section>
  );
}

export default PageHeader;

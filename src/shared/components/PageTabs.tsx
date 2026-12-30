import { useCallback, useLayoutEffect, useRef, type CSSProperties, type KeyboardEvent } from "react";
import { NavLink, useLocation } from "react-router-dom";
import type { IconType } from "react-icons";
import { FiPlus } from "react-icons/fi";
import styles from "../css/PageTabs.module.css";
import { slideIn, whatFollows } from "../motion/slideIn";
import { pageGroupFor } from "../utils/pageIcons";
import { pageTabIds } from "../utils/pageTabIds";

/** A tab that shows a panel on this page (`?tab=`). */
export interface PageTab<T extends string> {
  id: T;
  label: string;
  /** Beside the word wherever the whole row has room for them. */
  icon: IconType;
}

/** A tab that is a child route of the section — «Σύνοψη · Πληρωμές · Όλα». */
export interface PageTabLink {
  to: string;
  label: string;
  icon: IconType;
  /** A count on it — what waits there. Zero draws nothing. */
  badge?: number;
  badgeTone?: "danger" | "warning";
  /** What the count means, read out with the tab's name. */
  badgeLabel?: string;
}

interface Common {
  /** What the strip is, read out — usually the page's title. */
  label: string;
  /** Where the demo's guided tour points (`data-tour`). */
  "data-tour"?: string;
}

/** State tabs: one page, one panel per tab. */
interface StateTabs<T extends string> extends Common {
  /** Prefix of the tab and panel ids (`pageTabIds(base, id)`). */
  base: string;
  tabs: readonly PageTab<T>[];
  value: T;
  onChange: (tab: T) => void;
  links?: never;
}

/** Link tabs: each its own address, a child route of the section. */
interface LinkTabs extends Common {
  links: readonly PageTabLink[];
  base?: never;
  tabs?: never;
  value?: never;
  onChange?: never;
}

/**
 * Where each section's pill was, and on which tab, when its page went, by the strip's label: each page of a section draws a
 * strip of its own, so without this the pill would appear in its new place instead of sliding there.
 */
const lastSeen = new Map<string, { left: number; width: number; tab: number; at: number }>();
/** A page arriving this soon after the last one went is the next tab, not a visit back later. */
const NEXT_PAGE_MS = 1500;

const tabAt = (tab: HTMLElement) => [...(tab.parentElement?.children ?? [])].indexOf(tab);

/**
 * Keeps the pill under the chosen tab. It slides only from one tab to another; on arrival, or when the row itself changes
 * (window turned, fonts came), it is simply there. The same pass keeps the icons only if the whole row fits with them. What the
 * tab shows comes in from the side the pill went to.
 */
function usePill(name: string, chosen: string, words: string) {
  const strip = useRef<HTMLElement | null>(null);
  const pill = useRef<HTMLSpanElement | null>(null);
  const placed = useRef(false);

  useLayoutEffect(() => {
    const row = strip.current;
    const mark = pill.current;
    if (!row || !mark) return;

    const chosenTab = () => row.querySelector<HTMLElement>('[aria-selected="true"], [aria-current="page"]');
    const put = (left: number, width: number) => {
      mark.style.width = `${width}px`;
      mark.style.transform = `translateX(${left}px)`;
    };
    const still = (change: () => void) => {
      mark.style.transition = "none";
      change();
      void mark.offsetWidth;
      mark.style.transition = "";
    };
    const place = () => {
      // By where the last tab ends, not by the row's own scroll width: the pill, mid-slide, is in that too.
      delete row.dataset.words;
      const last = row.lastElementChild as HTMLElement;
      if (last.offsetLeft + last.offsetWidth > row.clientWidth) row.dataset.words = "only";
      const on = chosenTab();
      mark.hidden = !on;
      if (!on) return;
      put(on.offsetLeft, on.offsetWidth);
      lastSeen.set(name, { left: on.offsetLeft, width: on.offsetWidth, tab: tabAt(on), at: Date.now() });
      // In view: a phone opened on the last tab shows it, not the first ones only.
      if (on.offsetLeft < row.scrollLeft || on.offsetLeft + on.offsetWidth > row.scrollLeft + row.clientWidth) row.scrollLeft = Math.max(0, on.offsetLeft - (row.clientWidth - on.offsetWidth) / 2);
    };

    const before = lastSeen.get(name);
    const near = !!before && (placed.current || Date.now() - before.at < NEXT_PAGE_MS);
    if (placed.current) place();
    else if (before && near) {
      mark.hidden = false;
      still(() => put(before.left, before.width));
      place();
    } else still(place);
    placed.current = true;

    const now = chosenTab();
    const panel = now && document.getElementById(now.getAttribute("aria-controls") ?? "");
    const shown = panel ? [panel] : now?.matches("a") ? whatFollows(row.closest("section") ?? row) : [];
    const stop = now && before && near ? slideIn(shown, Math.sign(tabAt(now) - before.tab)) : undefined;

    const holder = row.parentElement;
    const size = () => `${holder?.clientWidth}x${holder?.clientHeight}`;
    const placedAt = size();
    let first = true;
    const watch =
      typeof ResizeObserver === "undefined" || !holder
        ? null
        : new ResizeObserver(() => {
            // It reports once as it starts: a row still as it was placed may be mid-slide. One opened in the background
            // hears that first report late, with the window already another size.
            const asPlaced = first && size() === placedAt;
            first = false;
            if (!asPlaced) still(place);
          });
    if (watch && holder) watch.observe(holder);
    return () => {
      stop?.();
      watch?.disconnect();
      const seen = lastSeen.get(name);
      if (seen) seen.at = Date.now();
    };
  }, [name, chosen, words]);

  const stripRef = useCallback((node: HTMLElement | null) => {
    strip.current = node;
  }, []);
  return { stripRef, pillRef: pill };
}

/**
 * The page's tabs, the one tab look on every page (DECISIONS [header:tabs]). `tabs`: a real tablist (arrow keys, Home and End
 * choose; ids from `pageTabIds`), the open tab kept in the address (`usePageTab`). `links`: the pages of a section, the same
 * the sidebar lists under it, with an optional count beside the word.
 */
export function PageTabs<T extends string>(props: StateTabs<T> | LinkTabs) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const { pathname } = useLocation();
  const words = props.links ? props.links.map((link) => `${link.label}${link.badge ?? ""}`).join("|") : props.tabs.map((tab) => tab.label).join("|");
  const { stripRef, pillRef } = usePill(props.label, props.links ? pathname : props.value, words);
  // The page's group, as the menu and the «+» wear it; the app's own shell where there is none (Settings).
  const group = pageGroupFor(pathname);
  const colour = { "--pill": group ? `var(--shell-${group}-day)` : "var(--shell-mid)", "--pill-edge": group ? `var(--add-group-${group})` : "var(--brand)" } as CSSProperties;

  if (props.links) {
    return (
      <nav ref={stripRef} className={styles.strip} style={colour} aria-label={props.label} data-tour={props["data-tour"]}>
        <span ref={pillRef} className={styles.pill} aria-hidden hidden />
        {props.links.map(({ to, label, icon: Icon, badge, badgeTone, badgeLabel }) => (
          <NavLink key={to} to={to} end className={({ isActive }) => `${styles.tab} ${isActive ? styles.active : ""}`} aria-label={badge ? `${label} — ${badgeLabel ?? badge}` : undefined}>
            <Icon className={styles.icon} aria-hidden />
            {label}
            {!!badge && (
              <span className={`${styles.badge} badge rounded-pill ${badgeTone === "warning" ? "text-bg-warning" : "text-bg-danger"}`} aria-hidden>
                {badge > 9 ? "9+" : badge}
              </span>
            )}
          </NavLink>
        ))}
      </nav>
    );
  }

  const { base, label, tabs, value, onChange } = props;
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const last = tabs.length - 1;
    const to =
      event.key === "ArrowRight" ? (index === last ? 0 : index + 1)
      : event.key === "ArrowLeft" ? (index === 0 ? last : index - 1)
      : event.key === "Home" ? 0
      : event.key === "End" ? last
      : undefined;
    if (to === undefined) return;
    event.preventDefault();
    onChange(tabs[to].id);
    buttons.current[to]?.focus();
  };

  return (
    <div ref={stripRef} className={styles.strip} style={colour} role="tablist" aria-label={label} data-tour={props["data-tour"]}>
      <span ref={pillRef} className={styles.pill} aria-hidden hidden />
      {tabs.map((tab, index) => {
        const on = tab.id === value;
        const ids = pageTabIds(base, tab.id);
        const Icon = tab.icon;
        return (
          <button
            key={tab.id}
            ref={(node) => {
              buttons.current[index] = node;
            }}
            type="button"
            role="tab"
            id={ids.tab}
            aria-controls={ids.panel}
            aria-selected={on}
            tabIndex={on ? 0 : -1}
            data-view={tab.id}
            className={`${styles.tab} ${on ? styles.active : ""}`}
            onClick={() => onChange(tab.id)}
            onKeyDown={(event) => onKeyDown(event, index)}
          >
            <Icon className={styles.icon} aria-hidden />
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}

/** A page's add beside its tabs: a round «+», a shape no tab has, so it never reads as one. Its words are its name and hover title. */
export function AddRound({ label, onClick, disabled, className = "" }: { label: string; onClick: () => void; disabled?: boolean; className?: string }) {
  const group = pageGroupFor(useLocation().pathname);
  return (
    <button type="button" className={`${styles.addRound} ${className}`} style={{ "--pill-edge": group ? `var(--add-group-${group})` : "var(--brand)" } as CSSProperties} onClick={onClick} disabled={disabled} aria-label={label} title={label}>
      <FiPlus aria-hidden />
    </button>
  );
}

export default PageTabs;

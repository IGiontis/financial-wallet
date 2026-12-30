import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { FiAlertCircle, FiCheck, FiChevronDown, FiX } from "react-icons/fi";
import { SearchInput } from "./SearchInput";
import { matchesQuery } from "../utils/search";
import { seenBottom } from "../utils/keyboardRoom";
import { useNarrowScreen } from "../hooks/useNarrowScreen";
import styles from "../css/SelectField.module.css";

/** One choice: what is stored, what is shown, and optionally an icon, a note on the right and the group it sits in. */
export interface SelectOption<V extends string | number = string> {
  value: V;
  label: string;
  icon?: ReactNode;
  /** On the right of the row — a balance, a count. */
  hint?: string;
  /** Rows with the same group sit under one small heading, in the order the groups first appear. */
  group?: string;
  /** More words the search finds it by (e.g. the English name). */
  keywords?: readonly string[];
  disabled?: boolean;
}

export interface SelectFieldProps<V extends string | number = string> {
  options: readonly SelectOption<V>[];
  /** Matched exactly: a number never finds the same number written as text. */
  value: V | null | undefined;
  /** Another choice was picked; picking the one already chosen only closes the list. */
  onChange: (value: V) => void;
  /** The reader is done with the field: focus left it, not merely moved into its own list. */
  onBlur?: () => void;
  /** Names the field for a screen reader when no `<Label htmlFor>` points at `id`. */
  label?: string;
  id?: string;
  placeholder?: string;
  /** A search box inside the list: on by itself once there are more than 7 choices. */
  searchable?: boolean;
  invalid?: boolean;
  disabled?: boolean;
  required?: boolean;
  /** The field's width follows its content (filters) rather than the row's. */
  inline?: boolean;
  /** Its words: `md` as in the inputs of a form, `sm` as in a row of filters. `sm` by itself when `inline`. */
  size?: "sm" | "md";
  /** A filter's «all»: with anything else chosen, a ✕ (or Delete on the field) goes back to it. */
  clearsTo?: V;
  className?: string;
}

/** Between the field and its list; the least the list keeps from the screen's edges; the room worth opening down into. */
const GAP = 6;
const EDGE = 8;
const ROOM = 240;

/**
 * The app's one select: a field that opens a searchable list, under the field on a wider screen, as a bottom sheet on a
 * phone. A menu, never a dialog, so it may open inside one: Escape closes the list and not the dialog behind it.
 */
export function SelectField<V extends string | number = string>({
  options,
  value,
  onChange,
  onBlur,
  label,
  id,
  placeholder,
  searchable,
  invalid = false,
  disabled = false,
  required = false,
  inline = false,
  size = inline ? "sm" : "md",
  clearsTo,
  className = "",
}: SelectFieldProps<V>) {
  const { t } = useTranslation();
  const phone = useNarrowScreen("(max-width: 575.98px)");
  const listId = useId();
  const fieldRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [place, setPlace] = useState<CSSProperties | null>(null);
  // Drawn inside the dialog it belongs to: a screen reader ignores everything outside an `aria-modal` one.
  const [host, setHost] = useState<Element | null>(null);
  // Which side the list opened on: it stays there while the search shortens it.
  const above = useRef(false);
  // A dialog closes on Escape's key-UP: the one that closed the list must not reach it.
  const swallowEscapeUp = useRef(false);
  // The arrows moved the choice (not the pointer): the row is brought into view.
  const byKey = useRef(false);

  const withSearch = searchable ?? options.length > 7;
  const chosen = options.find((o) => o.value === value);
  const shown = useMemo(() => options.filter((o) => !query || matchesQuery([o.label, ...(o.keywords ?? [])], query)), [options, query]);
  const enabled = shown.filter((o) => !o.disabled);

  const close = (refocus = true) => {
    setOpen(false);
    setQuery("");
    setPlace(null);
    if (refocus) fieldRef.current?.focus({ preventScroll: true });
    else onBlur?.();
  };
  const pick = (option: SelectOption<V>) => {
    if (option.disabled) return;
    if (option.value !== value) onChange(option.value);
    close();
  };
  const clears = clearsTo !== undefined && value !== clearsTo && !disabled;
  const clear = () => {
    onChange(clearsTo!);
    close();
  };
  const openList = () => {
    if (disabled) return;
    setActive(Math.max(0, enabled.findIndex((o) => o.value === value)));
    setHost(fieldRef.current?.closest(".modal") ?? null);
    setOpen(true);
  };

  /** Under the field, or over it where there is little room; never past an edge of the screen. */
  const settle = (opening: boolean) => {
    const field = fieldRef.current;
    const panel = panelRef.current;
    if (!field || !panel) return;
    const box = field.getBoundingClientRect();
    const screenW = document.documentElement.clientWidth || window.innerWidth;
    const screenH = document.documentElement.clientHeight || window.innerHeight;
    const under = seenBottom() - box.bottom - GAP - EDGE;
    const over = box.top - GAP - EDGE;
    if (opening) above.current = panel.offsetHeight > under && under < ROOM && over > under;
    const minWidth = Math.min(Math.max(box.width, 240), screenW - 2 * EDGE);
    const width = Math.max(panel.offsetWidth, minWidth);
    setPlace({
      ...(above.current ? { bottom: screenH - box.top + GAP } : { top: box.bottom + GAP }),
      left: Math.max(EDGE, Math.min(box.left, screenW - width - EDGE)),
      minWidth,
      maxHeight: `min(52vh, 24rem, ${Math.max(0, above.current ? over : under)}px)`,
    });
  };
  useLayoutEffect(() => {
    if (open && !phone) settle(true);
  }, [open, phone]);

  // It follows its field while what is behind it scrolls, and closes once the field has scrolled out of sight.
  useEffect(() => {
    if (!open || phone) return;
    const follow = (event: Event) => {
      const scroller = event.target;
      if (scroller instanceof Element) {
        if (panelRef.current?.contains(scroller) || !scroller.contains(fieldRef.current)) return;
        const box = fieldRef.current!.getBoundingClientRect();
        const seen = scroller.getBoundingClientRect();
        if (box.bottom <= seen.top || box.top >= seen.bottom) return close();
      }
      settle(false);
    };
    window.addEventListener("scroll", follow, true);
    window.addEventListener("resize", follow);
    return () => {
      window.removeEventListener("scroll", follow, true);
      window.removeEventListener("resize", follow);
    };
  });

  // A click or the focus going anywhere else closes it, as a menu does. On a phone the scrim takes that tap itself, so
  // it never presses what lies behind. The field's own label is part of the field.
  useEffect(() => {
    if (!open || phone) return;
    const away = (event: Event) => {
      const own = [panelRef.current, fieldRef.current, ...(fieldRef.current?.labels ?? [])];
      if (!own.some((el) => el?.contains(event.target as Node))) close(false);
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("focusin", away);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("focusin", away);
    };
  });

  // React hands the list's keys to the form and the dialog around the field: the ones used here stop here.
  const onKey = (event: React.KeyboardEvent) => {
    if (event.key === "Tab") {
      // Back on the field first, so Tab goes on to the one after it.
      close();
      return;
    }
    if (!["Escape", "ArrowDown", "ArrowUp", "Enter"].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape") {
      swallowEscapeUp.current = true;
      close();
    } else if (event.key === "Enter") {
      if (enabled[active]) pick(enabled[active]);
    } else {
      const step = event.key === "ArrowDown" ? 1 : -1;
      byKey.current = true;
      setActive((i) => (enabled.length ? (i + step + enabled.length) % enabled.length : 0));
    }
  };
  const onKeyUp = (event: React.KeyboardEvent) => {
    if (event.key !== "Escape" || !swallowEscapeUp.current) return;
    swallowEscapeUp.current = false;
    event.stopPropagation();
  };

  const search = (text: string) => {
    setQuery(text);
    setActive(0);
  };

  // Groups in the order they first appear.
  const groups = useMemo(() => {
    const out: { name?: string; rows: SelectOption<V>[] }[] = [];
    for (const option of shown) {
      const last = out[out.length - 1];
      if (last && last.name === option.group) last.rows.push(option);
      else out.push({ name: option.group, rows: [option] });
    }
    return out;
  }, [shown]);

  const panel = open && (
    <>
      {phone && <div className={styles.scrim} aria-hidden onClick={(event) => { event.stopPropagation(); close(); }} />}
      <div
        ref={panelRef}
        className={`${styles.panel} ${phone ? styles.sheet : ""}`}
        style={phone || !place ? undefined : place}
        tabIndex={-1}
        // Nor is a click in the list a click on the row or card the field may sit in.
        onClick={(event) => event.stopPropagation()}
        onKeyDown={onKey}
        onKeyUp={onKeyUp}
      >
        {phone && <div className={styles.grab} aria-hidden />}
        {phone && label && <div className={styles.sheetTitle}>{label}</div>}
        {withSearch && (
          <div className={styles.find}>
            <SearchInput value={query} onChange={search} block size="sm" ariaLabel={t("common.search")} />
          </div>
        )}
        <div className={styles.list} role="listbox" id={listId} aria-label={label}>
          {groups.map((group, g) => (
            <div key={`${group.name ?? ""}-${g}`} role="group" aria-label={group.name}>
              {group.name && <div className={styles.group}>{group.name}</div>}
              {group.rows.map((option) => {
                const isChosen = option.value === value;
                const isActive = enabled[active]?.value === option.value;
                return (
                  <button
                    key={String(option.value)}
                    type="button"
                    role="option"
                    aria-selected={isChosen}
                    disabled={option.disabled}
                    data-active={isActive || undefined}
                    className={`${styles.option} ${isChosen ? styles.chosen : ""} ${isActive ? styles.active : ""}`}
                    onClick={() => pick(option)}
                    onMouseEnter={() => setActive(enabled.findIndex((o) => o.value === option.value))}
                  >
                    {option.icon && <span className={styles.icon} aria-hidden>{option.icon}</span>}
                    <span className={styles.optionLabel}>{option.label}</span>
                    {option.hint && <span className={styles.hint}>{option.hint}</span>}
                    {isChosen && <FiCheck className={styles.tick} aria-hidden />}
                  </button>
                );
              })}
            </div>
          ))}
          {shown.length === 0 && <div className={styles.empty}>{t("common.noMatches")}</div>}
        </div>
      </div>
    </>
  );

  // Focus goes to the list's search, or on a phone to the chosen row: the search would bring up the keyboard over the sheet.
  // Once the list has its height, so the chosen row can be put in the middle of it.
  const placed = phone || place !== null;
  useEffect(() => {
    const panel = panelRef.current;
    if (!open || !placed || !panel) return;
    const row = panel.querySelector<HTMLElement>('[aria-selected="true"]:enabled') ?? panel.querySelector<HTMLElement>('[role="option"]:enabled');
    const list = panel.querySelector<HTMLElement>('[role="listbox"]');
    if (row && list) list.scrollTop += row.getBoundingClientRect().top - list.getBoundingClientRect().top - (list.clientHeight - row.offsetHeight) / 2;
    ((phone ? null : panel.querySelector<HTMLElement>("input")) ?? row ?? panel).focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, placed]);

  // The arrows carry the focus with them, except out of the search box, where the reader is typing.
  useEffect(() => {
    if (!open || !byKey.current) return;
    byKey.current = false;
    const row = panelRef.current?.querySelector<HTMLElement>("[data-active]");
    row?.scrollIntoView?.({ block: "nearest" });
    if (!(document.activeElement instanceof HTMLInputElement)) row?.focus({ preventScroll: true });
  }, [open, active]);

  return (
    <>
      <button
        ref={fieldRef}
        id={id}
        type="button"
        // A combobox: named by its label, its value the words inside it. `is-invalid` shows the FormFeedback after it.
        role="combobox"
        className={`${styles.field} ${size === "sm" ? styles.sm : ""} ${inline ? styles.inline : ""} ${invalid ? `is-invalid ${styles.invalid}` : ""} ${className}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={label && !id ? label : undefined}
        aria-required={required || undefined}
        aria-invalid={invalid || undefined}
        disabled={disabled}
        onClick={() => (open ? close() : openList())}
        onKeyDown={(event) => {
          swallowEscapeUp.current = false;
          if (clears && (event.key === "Delete" || event.key === "Backspace")) {
            event.preventDefault();
            clear();
          }
          if (!open && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
            event.preventDefault();
            openList();
          }
        }}
        onKeyUp={onKeyUp}
        onBlur={() => {
          if (!panelRef.current) onBlur?.();
        }}
      >
        {chosen?.icon && <span className={styles.icon} aria-hidden>{chosen.icon}</span>}
        <span className={chosen ? styles.value : styles.placeholder}>{chosen?.label ?? placeholder ?? "—"}</span>
        {/* As Bootstrap marks a wrong input beside it. */}
        {invalid && <FiAlertCircle className={styles.warn} aria-hidden />}
        {clears ? (
          // Inside the field, so for the finger and the mouse; a keyboard has Delete, and «all» is first in the list.
          <span
            className={styles.clear}
            title={t("common.clear")}
            aria-hidden
            onClick={(event) => {
              event.stopPropagation();
              clear();
            }}
          >
            <FiX size={16} />
          </span>
        ) : (
          <FiChevronDown className={styles.chevron} aria-hidden />
        )}
      </button>
      {panel && createPortal(panel, host ?? document.body)}
    </>
  );
}

export default SelectField;

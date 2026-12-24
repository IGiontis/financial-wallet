import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { FiCheck, FiChevronDown } from "react-icons/fi";
import { SearchInput } from "./SearchInput";
import { matchesQuery } from "../utils/search";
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
  value: V | null | undefined;
  onChange: (value: V) => void;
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
  className?: string;
}

/**
 * The app's one select (R68, the kit sheet approved 2026-12-20): a field that opens a list with a search in it — under
 * the field on a wider screen, as a sheet from the bottom on a phone. It is a menu, never a dialog, so it may open from
 * inside a dialog. The search finds the way every search does (`matchesQuery`: accents, case and Greeklish never matter).
 */
export function SelectField<V extends string | number = string>({
  options,
  value,
  onChange,
  label,
  id,
  placeholder,
  searchable,
  invalid = false,
  disabled = false,
  required = false,
  inline = false,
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
  const [place, setPlace] = useState<{ top: number; left: number; width: number } | null>(null);

  const withSearch = searchable ?? options.length > 7;
  const chosen = options.find((o) => o.value === value);
  const shown = useMemo(() => options.filter((o) => !query || matchesQuery([o.label, ...(o.keywords ?? [])], query)), [options, query]);
  const enabled = shown.filter((o) => !o.disabled);

  const close = (refocus = true) => {
    setOpen(false);
    setQuery("");
    if (refocus) fieldRef.current?.focus();
  };
  const pick = (option: SelectOption<V>) => {
    if (option.disabled) return;
    onChange(option.value);
    close();
  };
  const openList = () => {
    if (disabled) return;
    const box = fieldRef.current?.getBoundingClientRect();
    if (box) setPlace({ top: box.bottom + 6, left: box.left, width: box.width });
    setActive(Math.max(0, enabled.findIndex((o) => o.value === value)));
    setOpen(true);
  };

  // A tap or a click anywhere else closes it, as a menu does.
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!panelRef.current?.contains(target) && !fieldRef.current?.contains(target)) close(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  });

  const onKey = (event: React.KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((i) => (enabled.length ? (i + step + enabled.length) % enabled.length : 0));
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (enabled[active]) pick(enabled[active]);
    }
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
      {phone && <div className={styles.scrim} aria-hidden onPointerDown={() => close(false)} />}
      <div
        ref={panelRef}
        className={`${styles.panel} ${phone ? styles.sheet : ""}`}
        style={phone || !place ? undefined : { top: place.top, left: place.left, minWidth: Math.max(place.width, 240) }}
        onKeyDown={onKey}
      >
        {phone && <div className={styles.grab} aria-hidden />}
        {phone && label && <div className={styles.sheetTitle}>{label}</div>}
        {withSearch && (
          <div className={styles.find}>
            <SearchInput value={query} onChange={setQuery} block size="sm" ariaLabel={t("common.search")} />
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
                    className={`${styles.option} ${isChosen ? styles.chosen : ""} ${isActive ? styles.active : ""}`}
                    onClick={() => pick(option)}
                    onMouseEnter={() => setActive(enabled.findIndex((o) => o.value === option.value))}
                  >
                    {option.icon && <span className={styles.icon}>{option.icon}</span>}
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

  // Focus goes into the list: to its search, or to the chosen row.
  useEffect(() => {
    if (!open) return;
    const target = panelRef.current?.querySelector<HTMLElement>("input") ?? panelRef.current?.querySelector<HTMLElement>('[aria-selected="true"], [role="option"]');
    target?.focus();
  }, [open]);

  return (
    <>
      <button
        ref={fieldRef}
        id={id}
        type="button"
        className={`${styles.field} ${inline ? styles.inline : ""} ${invalid ? styles.invalid : ""} ${className}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={label && !id ? `${label}: ${chosen?.label ?? placeholder ?? ""}` : undefined}
        aria-required={required || undefined}
        aria-invalid={invalid || undefined}
        disabled={disabled}
        onClick={() => (open ? close() : openList())}
        onKeyDown={(event) => {
          if (!open && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
            event.preventDefault();
            openList();
          }
        }}
      >
        {chosen?.icon && <span className={styles.icon}>{chosen.icon}</span>}
        <span className={chosen ? styles.value : styles.placeholder}>{chosen?.label ?? placeholder ?? "—"}</span>
        <FiChevronDown className={styles.chevron} aria-hidden />
      </button>
      {panel && createPortal(panel, document.body)}
    </>
  );
}

export default SelectField;

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Input } from "reactstrap";
import { SearchInput } from "../../../shared/components/SearchInput";
import { useTranslation } from "react-i18next";
import { useNarrowScreen } from "../../../shared/hooks/useNarrowScreen";
import { FiCheck, FiPlus, FiX } from "react-icons/fi";
import { filterPayees, isUnsavedPayee, payeeKey, payeeMatch, payeesByInitial } from "../payeeStore";
import styles from "./css/PayeeInput.module.css";
import { NameCheck } from "../../../shared/components/NameCheck";
import { matchNameIn } from "../../../shared/utils/nameMatch";
import { cleanLine } from "../../../shared/utils/cleanText";

const MENU_MAX_HEIGHT = 232;
/** Below this the anchored menu gives way to a full-height sheet. */
const VIEWPORT_MARGIN = 8;
/** Gap between the field and the menu, applied on whichever side it opens. */
const ANCHOR_GAP = 2;

interface PayeeInputProps {
  value: string;
  /** The user's saved list, already sorted. */
  payees: string[];
  invalid?: boolean;
  placeholder?: string;
  /** Locked because the chosen category already fills this in. */
  disabled?: boolean;
  onChange: (value: string) => void;
  onBlur?: () => void;
  /**
   * Translation keys for a list that is not payees.
   *
   * The behaviour here — offer what exists, never block something new — is not
   * about payees at all; the debts screen wants exactly it for the person a
   * loan is with. Only the wording was payee-specific, so that is the only
   * thing the caller replaces.
   */
  wording?: { field: string; useTyped: string; empty: string };
  /**
   * One-tap choices under the field — the few used most for the category in
   * hand. Most entries go to the same handful, so most never need the list.
   */
  suggested?: string[];
  /** The last few used, at the top of the phone's list before anything is typed. */
  recent?: string[];
  /** The form needs a name here: the field says so (`aria-required`); the label carries the star. */
  required?: boolean;
}

const PAYEE_WORDING = { field: "transactions.payee", useTyped: "transactions.useTypedPayee", empty: "transactions.noPayeeMatches" } as const;

/**
 * A suggestion with the letters typed so far drawn in the brand colour and
 * bold, the rest plain — so it is obvious why each one is on the list.
 */
export function MatchedName({ name, query }: { name: string; query: string }) {
  const hit = payeeMatch(name, query);
  if (!hit) return <>{name}</>;
  const [start, end] = hit;
  return (
    <>
      {name.slice(0, start)}
      <mark className={styles.hit}>{name.slice(start, end)}</mark>
      {name.slice(end)}
    </>
  );
}

/**
 * Picks from the saved payee list without ever blocking free text: the field is
 * an ordinary input that offers matches as you type, and anything unrecognised
 * is offered explicitly as "use this" so a one-off payee needs no setup.
 *
 * The menu is portalled to <body> and positioned against the viewport. Inside a
 * modal an in-flow menu is both clipped by the scrolling body and painted under
 * the neighbouring category select; escaping the modal's overflow and stacking
 * contexts is the only way to reliably clear them.
 *
 * Follows the ARIA combobox pattern — arrow keys move a virtual cursor while
 * focus stays in the input, so typing is never interrupted.
 */
export function PayeeInput({ value, payees, invalid, placeholder, disabled, onChange, onBlur, wording = PAYEE_WORDING, suggested = [], recent = [], required = false }: PayeeInputProps) {
  const { t } = useTranslation();
  const listId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const [open, setOpen] = useState(false);

  // A menu anchored to the field is the wrong shape on a phone: the keyboard
  // takes most of the screen, leaving the list a couple of rows squeezed into
  // whatever is left, inside a modal that is already scrolling. On a narrow
  // screen the same options open as a sheet that owns the screen instead.
  const narrow = useNarrowScreen();
  const [storedIndex, setActiveIndex] = useState(-1);
  const [rect, setRect] = useState<{ top: number; left: number; width: number; dropUp: boolean } | null>(null);

  const [search, setSearch] = useState("");
  // On a phone the sheet is where typing happens, into its own box; the field
  // underneath keeps showing the chosen payee until another is picked.
  const query = narrow ? search : value;
  const matches = useMemo(() => filterPayees(payees, query), [payees, query]);
  const grouped = useMemo(() => payeesByInitial(payees), [payees]);
  const showUseTyped = useMemo(() => isUnsavedPayee(payees, query), [payees, query]);
  // The name in the field against the saved ones (`matchName`). Never an
  // error here — a payee is free text — only a nudge: the same one spelled
  // another way («lidl» for «Lidl»), or a similar one («Sklavenitis» for
  // «Σκλαβενίτης»), offered with one tap. Spelled exactly as saved: nothing.
  const nameHint = useMemo(() => {
    const hit = matchNameIn(value, payees);
    return hit && !(hit.kind === "same" && hit.name === cleanLine(value)) ? hit : null;
  }, [payees, value]);

  // One flat list of what Enter can land on, so keyboard and mouse agree.
  const optionCount = matches.length + (showUseTyped ? 1 : 0);

  // Typing shortens the list, so a cursor parked on the old last option can
  // point past the end. Clamping here — rather than resetting it from an
  // effect — keeps it correct without an extra render pass.
  const activeIndex = storedIndex >= optionCount ? -1 : storedIndex;

  const measure = useCallback(() => {
    const input = inputRef.current;
    if (!input) return;

    const box = input.getBoundingClientRect();
    const below = window.innerHeight - box.bottom - VIEWPORT_MARGIN;
    const above = box.top - VIEWPORT_MARGIN;
    // Flip up only when below genuinely can't hold a useful menu and above is better.
    const dropUp = below < Math.min(MENU_MAX_HEIGHT, 140) && above > below;

    setRect({ top: dropUp ? box.top - ANCHOR_GAP : box.bottom + ANCHOR_GAP, left: box.left, width: box.width, dropUp });
  }, []);

  // Measure before paint so the menu never flashes at the wrong spot.
  useLayoutEffect(() => {
    if (open && !narrow) measure();
  }, [open, narrow, optionCount, measure]);

  useEffect(() => {
    if (!open || narrow) return;

    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!wrapRef.current?.contains(target) && !menuRef.current?.contains(target)) setOpen(false);
    };

    // A fixed menu doesn't travel with its anchor, so follow any scroll or
    // resize. Capture catches scrolling inside the modal body too.
    window.addEventListener("scroll", measure, true);
    window.addEventListener("resize", measure);
    document.addEventListener("pointerdown", onPointerDown);

    return () => {
      window.removeEventListener("scroll", measure, true);
      window.removeEventListener("resize", measure);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open, narrow, measure]);

  const commit = (name: string) => {
    onChange(name);
    setOpen(false);
    setSearch("");
    setActiveIndex(-1);
    // No onBlur here. Formik validates on "touched" against the values it
    // holds at that moment — which is still the old, empty one, since the new
    // value is only applied on the next render — so picking a chip flagged the
    // field as missing while filling it in.
  };

  const openSheet = () => {
    setSearch("");
    setOpen(true);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      if (optionCount === 0) return;
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActiveIndex((i) => (i + step + optionCount) % optionCount);
      return;
    }

    if (e.key === "Enter" && open && activeIndex >= 0) {
      // Only swallow Enter when a suggestion is actually highlighted —
      // otherwise it must still submit the form.
      e.preventDefault();
      commit(activeIndex < matches.length ? matches[activeIndex] : value.trim());
      return;
    }

    if (e.key === "Escape" && open) {
      e.preventDefault();
      setOpen(false);
      setActiveIndex(-1);
    }
  };

  const option = (label: string, index: number, isCreate = false) => (
    <div
      key={isCreate ? "__create__" : payeeKey(label)}
      id={`${listId}-opt-${index}`}
      role="option"
      aria-selected={index === activeIndex}
      className={`${styles.option} ${isCreate && matches.length > 0 ? styles.createRow : ""} ${index === activeIndex ? styles.optionActive : ""}`}
      // pointerdown fires before the input's blur, so the click isn't lost to
      // the menu closing first.
      onPointerDown={(e) => {
        e.preventDefault();
        commit(isCreate ? value.trim() : label);
      }}
      onMouseEnter={() => setActiveIndex(index)}
    >
      {isCreate && <FiPlus size={13} className="flex-shrink-0" />}
      <span className={styles.optionName}>{isCreate ? t(wording.useTyped, { name: value.trim() }) : <MatchedName name={label} query={value} />}</span>
    </div>
  );

  const sheetOption = (name: string) => (
    <button key={payeeKey(name)} type="button" className={styles.sheetOption} onClick={() => commit(name)}>
      <span className={styles.optionName}>
        <MatchedName name={name} query={search} />
      </span>
      {payeeKey(name) === payeeKey(value) && <FiCheck size={16} style={{ color: "var(--bs-primary)" }} aria-hidden />}
    </button>
  );

  return (
    <div className={styles.wrap} ref={wrapRef}>
      <Input
        innerRef={inputRef}
        disabled={disabled}
        type="text"
        name="description"
        autoComplete="off"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={activeIndex >= 0 ? `${listId}-opt-${activeIndex}` : undefined}
        aria-required={required || undefined}
        placeholder={placeholder}
        value={value}
        invalid={invalid}
        onChange={(e) => {
          onChange(e.target.value);
          setActiveIndex(-1);
          setOpen(true);
        }}
        onFocus={() => !narrow && setOpen(true)}
        onClick={() => narrow && !disabled && openSheet()}
        // Read-only on a phone: the tap opens the list, not a keyboard that
        // would cover it. Typing happens in the sheet's own search box.
        readOnly={narrow}
        className={styles.field}
        onKeyDown={handleKeyDown}
        onBlur={onBlur}
      />

      {suggested.length > 0 && !disabled && (
        <div className={styles.chips} role="group" aria-label={t("transactions.payeeSuggested")}>
          {suggested.map((name) => (
            <button
              key={payeeKey(name)}
              type="button"
              className={`${styles.chip} ${payeeKey(name) === payeeKey(value) ? styles.chipOn : ""}`}
              aria-pressed={payeeKey(name) === payeeKey(value)}
              onClick={() => commit(name)}
            >
              {name}
            </button>
          ))}
          <button type="button" className={`${styles.chip} ${styles.chipAll}`} onClick={() => (narrow ? openSheet() : inputRef.current?.focus())}>
            {t("transactions.payeeAll")}
          </button>
        </div>
      )}

      {!disabled && nameHint && (
        <NameCheck
          // Not refused: the same name spelled otherwise is offered as quietly as a similar one.
          match={{ ...nameHint, kind: "similar" }}
          label={nameHint.name}
          onUse={() => commit(nameHint.name)}
        />
      )}

      {open &&
        narrow &&
        createPortal(
          <div className={styles.sheet} role="dialog" aria-modal="true" aria-label={t(wording.field)}>
            <div className={styles.sheetHead}>
              <button type="button" className={styles.sheetClose} onClick={() => setOpen(false)} aria-label={t("common.close")}>
                <FiX size={18} />
              </button>
              <span className={styles.sheetTitle}>{t(wording.field)}</span>
            </div>

            <div className={styles.sheetSearch}>
              {/* Not focused on open: the keyboard would cover the list the
                  sheet exists to show. It comes up when the box is tapped. */}
              <SearchInput
                block
                placeholder={t("transactions.payeeSearch")}
                value={search}
                onChange={setSearch}
                onKeyDown={(e) => {
                  if (e.key !== "Enter") return;
                  e.preventDefault();
                  if (matches.length > 0) commit(matches[0]);
                  else if (search.trim()) commit(search.trim());
                }}
                ariaLabel={t(wording.field)}
              />
            </div>

            <div className={styles.sheetList} id={listId} role="listbox">
              {search.trim() === "" ? (
                <>
                  {recent.length > 0 && (
                    <div className={styles.sheetRecent}>
                      <div className={styles.sheetLetter}>{t("transactions.payeeRecent")}</div>
                      <div className={styles.chips}>
                        {recent.map((name) => (
                          <button key={payeeKey(name)} type="button" className={`${styles.chip} ${payeeKey(name) === payeeKey(value) ? styles.chipOn : ""}`} onClick={() => commit(name)}>
                            {name}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  {grouped.map((group) => (
                    <div key={group.letter}>
                      <div className={styles.sheetLetter}>{group.letter}</div>
                      {group.names.map((name) => sheetOption(name))}
                    </div>
                  ))}
                  {payees.length === 0 && <p className={styles.sheetEmpty}>{t(wording.empty)}</p>}
                </>
              ) : (
                <>
                  {matches.map((name) => sheetOption(name))}
                  {showUseTyped && (
                    <button type="button" className={`${styles.sheetOption} ${styles.sheetCreate}`} onClick={() => commit(search.trim())}>
                      <FiPlus size={14} aria-hidden />
                      <span className={styles.optionName}>{t(wording.useTyped, { name: search.trim() })}</span>
                    </button>
                  )}
                  {optionCount === 0 && <p className={styles.sheetEmpty}>{t(wording.empty)}</p>}
                </>
              )}
            </div>
          </div>,
          document.body,
        )}

      {open &&
        !narrow &&
        optionCount > 0 &&
        rect &&
        createPortal(
          <div
            ref={menuRef}
            id={listId}
            role="listbox"
            className={styles.menu}
            style={{
              top: rect.top,
              left: rect.left,
              width: rect.width,
              // Anchoring by transform keeps the menu glued to the field
              // whichever way it opens, without a second measuring pass.
              transform: rect.dropUp ? "translateY(-100%)" : undefined,
              maxHeight: MENU_MAX_HEIGHT,
            }}
          >
            {matches.map((name, i) => option(name, i))}
            {showUseTyped && option(value.trim(), matches.length, true)}
          </div>,
          document.body,
        )}
    </div>
  );
}

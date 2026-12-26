import { forwardRef } from "react";
import DatePicker, { registerLocale } from "react-datepicker";
import { useTranslation } from "react-i18next";
import { FiCalendar } from "react-icons/fi";
import { parseISODay, parseISOMonth, PICKER_DAY, PICKER_MONTH, pickerLocale, toISODay, toISOMonth } from "../utils/dates";
import { useNarrowScreen } from "../hooks/useNarrowScreen";
import { useToday } from "../hooks/useToday";
import styles from "./css/DateField.module.css";

// Registered once at module load — react-datepicker resolves locales by name.
registerLocale("el", pickerLocale("el"));
registerLocale("en", pickerLocale("en"));

interface DateFieldProps {
  /** ISO day string (yyyy-MM-dd), or "" when empty — the shape the forms already hold. */
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  invalid?: boolean;
  disabled?: boolean;
  placeholder?: string;
  minDate?: Date;
  maxDate?: Date;
  name?: string;
  id?: string;
  /** Matches Bootstrap's form-control-sm. */
  small?: boolean;
  /** Lets the field be cleared back to "". Off by default: most are required. */
  clearable?: boolean;
  /**
   * Pick a month rather than a day, storing "yyyy-MM".
   *
   * For the things budgeted by the month — a season that runs December to
   * April — where asking for a day would invite a precision nobody has.
   */
  month?: boolean;
  /**
   * The date of something that HAPPENED (a payment, a deposit, «Ήρθε», a
   * closing): the days after today are greyed out, today from the shared
   * `useToday`, so it moves on at midnight. The form still checks the value
   * with `happenedDayError` (`shared/utils/dates.ts`) — a stored future
   * day shows as it is and is refused only if changed. Planned dates (due days,
   * deadlines, schedules) leave it off.
   */
  happened?: boolean;
}

/**
 * The visible control. A button rather than an input: the calendar is the only
 * way to change the value, so a text cursor would promise editing that isn't
 * there.
 */
const DateButton = forwardRef<HTMLButtonElement, { value?: string; onClick?: () => void; placeholder?: string; invalid?: boolean; disabled?: boolean; small?: boolean; id?: string }>(
  ({ value, onClick, placeholder, invalid, disabled, small, id }, ref) => (
    <button
      type="button"
      id={id}
      ref={ref}
      onClick={onClick}
      disabled={disabled}
      className={`form-control ${small ? "form-control-sm" : ""} ${styles.control} ${invalid ? "is-invalid" : ""}`}
    >
      <span className={value ? undefined : styles.placeholder}>{value || placeholder || "—"}</span>
      <FiCalendar size={small ? 13 : 15} className={styles.icon} aria-hidden />
    </button>
  ),
);
DateButton.displayName = "DateButton";

/**
 * Every date field in the app.
 *
 * Replaces `<input type="date">`, which looks native and therefore behaves
 * differently everywhere: on a desktop browser the calendar only opens from a
 * small icon at the right-hand edge — a target you have to aim at, on a field
 * that otherwise looks clickable — and the text half accepts typing in whatever
 * order the OS locale decided. One component instead gives the same calendar,
 * the same Greek month names and the same dark theme on every screen, and the
 * whole field opens it.
 *
 * The value stays an ISO day string rather than a `Date`, so this drops into
 * the Formik forms that already store dates that way — no conversion at every
 * call site, and no timezone drift from round-tripping through `Date`.
 */
export function DateField({ value, onChange, onBlur, invalid, disabled, placeholder, minDate, maxDate, name, id, small, clearable, month, happened }: DateFieldProps) {
  const { i18n } = useTranslation();
  const locale = i18n.resolvedLanguage?.startsWith("el") ? "el" : "en";
  const narrow = useNarrowScreen();
  const today = useToday();
  // The earlier of the two, when a form also sets its own latest day.
  const latest = happened && (!maxDate || maxDate > today) ? today : maxDate;

  return (
    <DatePicker
      selected={month ? parseISOMonth(value) : parseISODay(value)}
      onChange={(date: Date | null) => onChange(date ? (month ? toISOMonth(date) : toISODay(date)) : "")}
      onBlur={onBlur}
      locale={locale}
      dateFormat={month ? PICKER_MONTH : PICKER_DAY}
      minDate={minDate}
      maxDate={latest}
      name={name}
      // On the picker rather than only on the button underneath: react-datepicker
      // clones the custom input and overwrites its `id` with its own, so an id
      // set on the button alone disappeared and every `htmlFor` pointing at one
      // of these fields dangled.
      id={id}
      disabled={disabled}
      isClearable={clearable}
      // Handed to the button as its placeholder. Without it the library passes its
      // own, empty, over the one given to the button, and every empty field read "—".
      placeholderText={placeholder}
      showPopperArrow={false}
      // In month mode the grid *is* the twelve months, so the dropdowns would
      // duplicate it.
      showMonthYearPicker={month}
      // Month and year as dropdowns. Without them the only way to a date is the
      // arrows, one month per press — so "20 December 2027" from today is
      // fifteen presses, and a birth year is a hundred and eighty. The header
      // is the one place a date picker can be genuinely faster than typing.
      showMonthDropdown={!month}
      showYearDropdown={!month}
      // Native selects: on a phone that is the OS wheel, and on a desktop a
      // list you can type into. `yearDropdownItemNumber` and
      // `scrollableYearDropdown` belong to the scroll mode and do nothing here.
      dropdownMode="select"
      // Portalled so the calendar is never clipped by a modal body's overflow,
      // which is where most of these fields live.
      portalId="datepicker-portal"
      // On a phone a calendar anchored to its field has nowhere to go: there is
      // no room beside it and rarely enough below, so it was ending up at the
      // bottom of the page, a long way from the field that opened it. Below the
      // `sm` breakpoint it becomes a centred sheet instead — which is what
      // `withPortal` is for.
      withPortal={narrow}
      popperPlacement="bottom-start"
      customInput={<DateButton placeholder={placeholder} invalid={invalid} small={small} id={id} />}
      calendarClassName={styles.calendar}
    />
  );
}

/** A button that is only its caption — the trigger of `MonthPicker`, which draws the picker around it. */
const CaptionButton = forwardRef<HTMLButtonElement, { onClick?: () => void; caption: React.ReactNode; className?: string; label?: string }>(({ onClick, caption, className, label }, ref) => (
  <button type="button" ref={ref} onClick={onClick} className={className} aria-label={label}>
    {caption}
  </button>
));
CaptionButton.displayName = "CaptionButton";

/**
 * The same calendar as `DateField`, in month mode, opened from any button — for
 * a page whose title *is* the month ("October 2026") and should open the grid
 * of months, with the year to change beside it.
 *
 * It shares the portal, the locale and the narrow-screen sheet with `DateField`
 * on purpose: one calendar, whichever way it was opened.
 */
export function MonthPicker({
  value,
  onChange,
  minDate,
  maxDate,
  caption,
  className,
  label,
}: {
  value: Date;
  onChange: (month: Date) => void;
  minDate?: Date;
  maxDate?: Date;
  caption: React.ReactNode;
  className?: string;
  label?: string;
}) {
  const { i18n } = useTranslation();
  const locale = i18n.resolvedLanguage?.startsWith("el") ? "el" : "en";
  const narrow = useNarrowScreen();

  return (
    <DatePicker
      selected={value}
      onChange={(date: Date | null) => date && onChange(new Date(date.getFullYear(), date.getMonth(), 1))}
      locale={locale}
      dateFormat={PICKER_MONTH}
      minDate={minDate}
      maxDate={maxDate}
      showMonthYearPicker
      showPopperArrow={false}
      portalId="datepicker-portal"
      withPortal={narrow}
      popperPlacement="bottom"
      customInput={<CaptionButton caption={caption} className={className} label={label} />}
      calendarClassName={styles.calendar}
    />
  );
}

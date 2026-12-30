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
  /** For a compact row, beside a small amount field; in a filter row leave it out (`--control-h`). */
  small?: boolean;
  /** Lets the field be cleared back to "". Off by default: most are required. */
  clearable?: boolean;
  /** Pick a month rather than a day, storing "yyyy-MM": for things budgeted by the month. */
  month?: boolean;
  /**
   * The date of something that HAPPENED: the days after today are greyed out. The form still checks the value with
   * `happenedDayError` (`shared/utils/dates.ts`): a stored future day shows as it is and is refused only if changed.
   * Planned dates (due days, deadlines, schedules) leave it off.
   */
  happened?: boolean;
}

/** A button rather than an input: the calendar is the only way to change the value, so a text cursor would promise editing. */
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
 * Every date field in the app, in place of `<input type="date">`, which behaves differently in every browser and OS.
 * The value is an ISO day string, never a `Date`: that is how the forms store it, and it avoids timezone drift.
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
      // On the picker, not only on the button: react-datepicker overwrites its custom input's `id` with its own, so every
      // `htmlFor` pointing at the field would dangle.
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
      // Month and year as dropdowns: with the arrows alone, one month a press, a birth year is a hundred and eighty presses.
      showMonthDropdown={!month}
      showYearDropdown={!month}
      // Native selects: the OS wheel on a phone, a list you can type into on a desktop. `yearDropdownItemNumber` and
      // `scrollableYearDropdown` do nothing in this mode.
      dropdownMode="select"
      // Portalled so the calendar is never clipped by a modal body's overflow,
      // which is where most of these fields live.
      portalId="datepicker-portal"
      // Below `sm` a calendar anchored to its field has no room and lands far from it: `withPortal` makes it a centred sheet.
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
 * `DateField`'s calendar in month mode, opened from any button: for a page whose title *is* the month. Shares the portal,
 * the locale and the narrow-screen sheet with it.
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

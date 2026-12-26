import type { CSSProperties, FocusEventHandler, ReactNode } from "react";
import { Input, InputGroup, InputGroupText } from "reactstrap";
import { useCurrencyConverter } from "../hooks/useCurrencyConverter";
import { currencySymbol } from "../utils/currency";
import styles from "../css/MoneyInput.module.css";
import { DecimalInput } from "./DecimalInput";

/**
 * Every box an amount of money is typed into, with the currency's sign in a grey cell at its END. `currency` is the one the
 * figure is TYPED in: leave it out for the display currency; a few forms (a bank reading, a debt) take the base currency.
 */
export interface MoneyInputProps {
  id?: string;
  name?: string;
  value: string | number;
  onChange: (value: string) => void;
  onBlur?: () => void;
  onFocus?: FocusEventHandler<HTMLInputElement>;
  /** The currency the figure is typed in; the display currency when left out. */
  currency?: string;
  /** `"number"` (default): a figure, handed to the form with a dot (`DecimalInput`). `"text"`: free text for a form that reads it with `parseAmount` («1.234,56»). */
  type?: "number" | "text";
  invalid?: boolean;
  placeholder?: string;
  autoFocus?: boolean;
  readOnly?: boolean;
  disabled?: boolean;
  required?: boolean;
  /** Smallest accepted amount; 0.01 unless the form allows zero. `null` or a negative lets a minus be typed. The FORM checks the figure. */
  min?: number | null;
  /** The small field of a compact row (`InputGroup size="sm"`). */
  size?: "sm";
  /** The field's name for a screen reader when no `<Label for>` names it. */
  ariaLabel?: string;
  /** Under the field, inside the group — a `FormFeedback` shows only when it is a sibling of the input. */
  children?: ReactNode;
  /** On the group (width, layout). */
  className?: string;
  /** On the input itself (a large figure, right-aligned numbers). */
  inputClassName?: string;
  inputStyle?: CSSProperties;
}

export function MoneyInput({
  id,
  name,
  value,
  onChange,
  onBlur,
  onFocus,
  currency,
  type = "number",
  invalid,
  placeholder = "0,00",
  autoFocus,
  readOnly,
  disabled,
  required,
  min = 0.01,
  size,
  ariaLabel,
  children,
  className = "",
  inputClassName,
  inputStyle,
}: MoneyInputProps) {
  const { displayCurrency } = useCurrencyConverter();
  const sign = currencySymbol(currency ?? displayCurrency);
  const shared = {
    id,
    name,
    "aria-required": required || undefined,
    "aria-label": ariaLabel,
    autoFocus,
    readOnly,
    disabled,
    placeholder,
    invalid,
    className: inputClassName,
    style: inputStyle,
    onBlur,
    onFocus,
  };
  return (
    <InputGroup size={size} className={`${styles.group} ${className}`}>
      {type === "number" ? (
        // Takes «3,44» and «3.44» alike, on every phone (`DecimalInput`).
        <DecimalInput {...shared} value={value} onChange={onChange} allowNegative={min === null || min < 0} />
      ) : (
        <Input {...shared} type="text" inputMode="decimal" autoComplete="off" value={value} onChange={(e) => onChange(e.target.value)} />
      )}
      <InputGroupText className={styles.sign} title={currency ?? displayCurrency}>
        {sign}
      </InputGroupText>
      {children}
    </InputGroup>
  );
}

export default MoneyInput;

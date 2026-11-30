import { useState, type ComponentProps } from "react";
import { Input } from "reactstrap";

/**
 * Every box a number with decimals is typed into — amounts (`MoneyInput`),
 * litres, interest rates, goal parts.
 *
 * NOT the browser's number box (owner, 2026-11-30, SOS: on a friend's iPhone
 * «3,44» and «3.44» could not be typed). iOS Safari's `type="number"` refuses
 * the decimal key of a Greek keypad, or reports the half-typed «3,» as no
 * value at all, and the form then wipes what was typed. This is a text box with
 * the decimal keypad (`inputMode="decimal"`) that takes EITHER separator:
 *
 *   • what is typed stays on screen exactly as typed («3,4» stays «3,4»);
 *   • the form gets it with a dot («3.4»), so `Number(value)` works as before;
 *   • anything that is not a number is simply not taken — letters, a second
 *     separator, a minus where none is allowed. Thousands separators are not
 *     accepted: «1.234,5» is ambiguous, and the amounts here are typed bare.
 *
 * Fields that count whole things (months, days, instalments) keep the number
 * box: their keypad has no separator to go wrong.
 */
type InputProps = Omit<ComponentProps<typeof Input>, "type" | "value" | "onChange" | "min" | "step" | "inputMode">;

export interface DecimalInputProps extends InputProps {
  value: string | number | null | undefined;
  /** The typed figure with a dot for decimals — "" when the box is empty. */
  onChange: (value: string) => void;
  /** A minus sign is accepted (a «what if» balance may be below zero). */
  allowNegative?: boolean;
}

const asText = (value: string | number | null | undefined): string => (value === null || value === undefined ? "" : String(value));
const withDot = (text: string): string => text.replace(",", ".");

/** The same figure? «3,40», «3.4» and 3.4 are; «» and 0 are not. */
const sameFigure = (a: string, b: string): boolean => {
  if (a.trim() === "" || b.trim() === "") return a.trim() === b.trim();
  return Number(withDot(a)) === Number(withDot(b));
};

export function DecimalInput({ value, onChange, allowNegative = false, autoComplete = "off", ...rest }: DecimalInputProps) {
  const outside = asText(value);
  const [typed, setTyped] = useState(outside);
  const [seen, setSeen] = useState(outside);

  // The form changed the figure itself (a reset, a computed total): show its
  // value — unless it is the very figure on screen, half-typed «3,» included.
  if (outside !== seen) {
    setSeen(outside);
    if (!sameFigure(outside, typed)) setTyped(outside);
  }

  const shape = allowNegative ? /^-?\d*(?:[.,]\d*)?$/ : /^\d*(?:[.,]\d*)?$/;

  return (
    <Input
      {...rest}
      type="text"
      inputMode="decimal"
      autoComplete={autoComplete}
      value={typed}
      onChange={(e) => {
        const text = e.target.value.trim();
        if (!shape.test(text)) return;
        setTyped(text);
        const figure = withDot(text);
        setSeen(figure);
        onChange(figure);
      }}
    />
  );
}

export default DecimalInput;

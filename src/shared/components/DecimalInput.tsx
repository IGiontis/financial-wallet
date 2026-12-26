import { useState, type ComponentProps } from "react";
import { Input } from "reactstrap";

/**
 * Every box a number with decimals is typed into. NOT `type="number"`: iOS Safari refuses a Greek keypad's decimal key there,
 * or reports the half-typed «3,» as no value and the form wipes it. Takes EITHER separator, shows it as typed and hands the
 * form a dot; no thousands separators («1.234,5» is ambiguous). Fields that count whole things keep the number box.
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

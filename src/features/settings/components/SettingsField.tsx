import { useId } from "react";
import type { FormikValues, useFormik } from "formik";
import { useTranslation } from "react-i18next";
import { FormFeedback, FormGroup, Input, Label } from "reactstrap";
import { RequiredMark } from "../../../shared/components/RequiredMark";
import { validationMessage } from "../../../shared/utils/validationMessage";

interface SettingsFieldProps<V extends FormikValues> {
  form: ReturnType<typeof useFormik<V>>;
  name: keyof V & string;
  label: string;
  type?: "text" | "number" | "email" | "password";
  required?: boolean;
  placeholder?: string;
  min?: number;
  max?: number;
}

/** One typed answer of a settings form: its name, marked when it must be given, the box, and what is wrong with it. */
export function SettingsField<V extends FormikValues>({ form, name, label, type = "text", required = false, ...box }: SettingsFieldProps<V>) {
  const { t } = useTranslation();
  const id = useId();
  const error = form.touched[name] ? (form.errors[name] as string | undefined) : undefined;

  return (
    <FormGroup className="mb-0">
      <Label for={id} style={{ fontSize: "var(--fs-text)", fontWeight: 500 }}>
        {label}
        {required ? <RequiredMark /> : <span style={{ fontWeight: 400, color: "var(--color-text-secondary)" }}> ({t("common.optional")})</span>}
      </Label>
      <Input id={id} type={type} name={name} aria-required={required || undefined} value={form.values[name]} onChange={form.handleChange} onBlur={form.handleBlur} invalid={!!error} {...box} />
      <FormFeedback>{validationMessage(error, t)}</FormFeedback>
    </FormGroup>
  );
}

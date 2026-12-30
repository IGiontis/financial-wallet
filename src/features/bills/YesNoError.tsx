import type { useFormik } from "formik";
import { useTranslation } from "react-i18next";
import { validationMessage } from "../../shared/utils/validationMessage";
import type { BillFormValues } from "./billForm";

interface YesNoErrorProps {
  form: ReturnType<typeof useFormik<BillFormValues>>;
  name: "isActive" | "isVariableAmount" | "hasGrace" | "hasPause";
}

/** A yes / no question left unanswered: said only once Next was pressed on its step. */
export function YesNoError({ form, name }: YesNoErrorProps) {
  const { t } = useTranslation();
  return form.touched[name] && form.errors[name] ? <div className="invalid-feedback d-block">{validationMessage(form.errors[name], t)}</div> : null;
}

import * as Yup from "yup";
import type { BillFrequency } from "../../shared/types/IndexTypes";
import { parseISOMonth } from "../../shared/utils/dates";
import { instalmentsOf, maxInstalments, type BillFormValues } from "./billForm";

// What the bill form accepts. Messages are i18n keys ("key|count" for counted ones), translated where they are shown
// (`validationMessage`).
export const billSchema = Yup.object({
  name: Yup.string().required("validation.nameRequired").max(40, "validation.maxChars|40"),
  amount: Yup.number()
    .typeError("validation.amountNumber")
    .required("validation.amountRequired")
    .positive("validation.amountPositive")
    .max(1_000_000, "validation.amountTooLarge"),
  categoryId: Yup.string().required("validation.categoryRequired"),
  isVariableAmount: Yup.boolean().required("validation.answerYesNo"),
  hasGrace: Yup.boolean().required("validation.answerYesNo"),
  hasPause: Yup.boolean().required("validation.answerYesNo"),
  isActive: Yup.boolean().required("validation.answerYesNo"),
  frequency: Yup.mixed<BillFrequency>().oneOf(["weekly", "monthly", "yearly"]).required(),
  graceDays: Yup.number().when("hasGrace", {
    is: true,
    then: (schema) => schema.typeError("validation.mustBeNumber").min(1, "validation.graceMin").max(120, "validation.graceMax").required("validation.required"),
    otherwise: (schema) => schema.notRequired(),
  }),
  intervalCount: Yup.number().typeError("validation.mustBeNumber").min(1, "validation.intervalMin").max(24, "validation.intervalMax").required("validation.required"),
  installmentCount: Yup.number().typeError("validation.mustBeNumber").min(1, "validation.installmentMin").required("validation.required").when(["frequency", "intervalCount"], ([frequency, intervalCount], schema) => {
    const { canSplit } = instalmentsOf({ frequency, intervalCount, installmentCount: 1, installmentIntervalMonths: 1 });
    const most = maxInstalments({ frequency, intervalCount });
    return canSplit ? schema.max(most, `validation.installmentMax|${most}`) : schema;
  }),
  notes: Yup.string().max(200, "validation.maxChars|200"),
  pauseFrom: Yup.string().when("hasPause", {
    is: true,
    then: (schema) => schema.required("validation.required"),
  }),
  // Every year, the months are picked on the grid; a stored run (`pauseTo`) still counts until it is touched.
  pauseMonths: Yup.mixed<number[]>().nullable().when(["hasPause", "pauseKind", "pauseYearly"], {
    is: (hasPause: boolean, kind: string, yearly: boolean) => hasPause && kind === "stretch" && yearly,
    then: (schema) =>
      schema.test("some-month", "validation.pauseMonthsRequired", function (value) {
        return Array.isArray(value) ? value.length > 0 : !!parseISOMonth((this.parent as BillFormValues).pauseTo ?? "");
      }),
  }),
  pauseTo: Yup.string().when(["hasPause", "pauseKind", "pauseYearly"], {
    is: (hasPause: boolean, kind: string, yearly: boolean) => hasPause && kind === "stretch" && !yearly,
    then: (schema) =>
      schema
        .required("validation.pauseToRequired")
        // A yearly pause wraps the new year — November to March — so only
        // a one-off stretch can end before it starts.
        .test("after-start", "validation.pauseEndBeforeStart", function (value) {
          const { pauseFrom, pauseYearly } = this.parent as BillFormValues;
          const from = parseISOMonth(pauseFrom ?? "");
          const to = parseISOMonth(value ?? "");
          return pauseYearly || !from || !to || to >= from;
        }),
  }),
});

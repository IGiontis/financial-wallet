import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useFormik } from "formik";
import i18n from "../../i18n";
import { BillExtrasStep } from "./BillExtrasStep";
import { BillWhenStep } from "./BillWhenStep";
import type { BillFormValues } from "./billForm";

// The bill form's two long steps on their own: which questions each answer opens, and the figures they promise before a save.

vi.mock("../../firebase/firestore", () => ({ getUser: vi.fn(() => Promise.resolve(null)) }));
vi.mock("../../firebase/exchangeRate", async (real) => ({ ...(await real<object>()), fetchExchangeRates: vi.fn(() => new Promise(() => {})), readStoredRates: () => undefined }));

const start = {
  name: "Gym",
  amount: 360,
  isVariableAmount: false,
  categoryId: "c1",
  frequency: "monthly",
  intervalCount: 1,
  installmentCount: 1,
  installmentIntervalMonths: 1,
  anchorMonth: "2026-12",
  startsOn: "",
  dueDay: "",
  dueMonth: "",
  hasGrace: false,
  graceDays: "",
  hasPause: false,
  pauseKind: "stretch",
  pauseFrom: "2027-01",
  pauseTo: "",
  pauseYearly: false,
  pauseMonths: null,
  notes: "",
  isActive: true,
} as BillFormValues;

function Steps({ step, values, unfits }: { step: "when" | "extras"; values: Partial<BillFormValues>; unfits?: string }) {
  const form = useFormik<BillFormValues>({ initialValues: { ...start, ...values }, onSubmit: () => undefined });
  return step === "when" ? <BillWhenStep form={form} unfits={unfits} /> : <BillExtrasStep form={form} />;
}
const show = (step: "when" | "extras", values: Partial<BillFormValues> = {}, unfits?: string) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Steps step={step} values={values} unfits={unfits} />
    </QueryClientProvider>,
  );
const has = (selector: string) => document.querySelector(selector) !== null;

beforeAll(async () => {
  window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});
afterEach(cleanup);

describe("«When»", () => {
  it("asks for the day the period has: of the week, of the month, or of a month of the year", () => {
    const asked = (["weekly", "monthly", "yearly"] as const).map((frequency) => {
      show("when", { frequency });
      const seen = ["#bill-weekday", "#bill-due-day", "#bill-due-month"].map(has);
      cleanup();
      return seen;
    });
    expect(asked).toEqual([[true, false, false], [false, true, false], [false, false, true]]);
  });

  it("the first month and the instalments only for a period of several months, with what each instalment is", () => {
    show("when");
    expect([has("#bill-anchor-month"), has('[name="installmentCount"]')]).toEqual([false, false]);
    cleanup();
    show("when", { intervalCount: 3, installmentCount: 3 });
    expect([has("#bill-anchor-month"), has('[name="installmentCount"]')]).toEqual([true, true]);
    // 360 in three.
    expect(screen.getByText(/120[.,]00/)).toBeInTheDocument();
  });

  it("says when what is paid ahead no longer fits", () => {
    show("when", {}, "Paid until May no longer fits");
    expect(screen.getByRole("alert")).toHaveTextContent("Paid until May");
  });
});

describe("«Details»", () => {
  it("a pause of two months a year: ten twelfths of the month's cost, beside the whole", () => {
    show("extras", { amount: 60, hasPause: true, pauseYearly: true, pauseMonths: [6, 7] });
    const promised = screen.getByText(/50[.,]00/);
    expect(promised).toHaveTextContent(/60[.,]00/);
  });

  it("one stretch says its months, both ends counted; for good asks no end", async () => {
    show("extras", { hasPause: true, pauseFrom: "2026-11", pauseTo: "2027-02" });
    expect(screen.getByText(i18n.t("bills.pausePreviewStretch", { count: 4 }))).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText(i18n.t("bills.pauseForever")));
    expect(screen.getByText(i18n.t("bills.pausePreviewForever"))).toBeInTheDocument();
    expect(screen.queryByText(i18n.t("bills.pauseTo"))).toBeNull();
  });

  it("«No» to the days of grace takes the typed days off", async () => {
    show("extras", { hasGrace: true, graceDays: 25 });
    expect(document.querySelector<HTMLInputElement>('[name="graceDays"]')).toHaveValue(25);
    const [yes, no] = screen.getAllByRole("radio");
    await userEvent.click(no);
    await userEvent.click(yes);
    expect(document.querySelector<HTMLInputElement>('[name="graceDays"]')).toHaveValue(null);
  });
});

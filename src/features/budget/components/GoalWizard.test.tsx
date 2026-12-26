import { useEffect } from "react";
import { describe, it, expect, vi, beforeAll } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useFormik } from "formik";
import i18n from "../../../i18n";
import { pickFrom } from "../../../test/selectField";
import { GoalLookStep, GoalTargetStep } from "./GoalWizard";
import type { GoalFieldValues } from "./goalWizardSteps";
import { useGoalPartsField } from "./useGoalPartsField";

// The two steps on a form of their own: what each answer stores, and when a fault is said.

vi.mock("../../../shared/hooks/useCurrencyConverter", () => ({ useCurrencyConverter: () => ({ baseCurrency: "EUR", displayCurrency: "EUR" }) }));

const EMPTY: GoalFieldValues = { categoryId: "", name: "", icon: "", color: "#3B82F6", notes: "", targetAmount: "", targetPeriod: "monthly", deadline: "", planFrom: "" };
const money = (n: number) => `€${n.toFixed(2)}`;

/** What the form holds, as last drawn. */
let held: GoalFieldValues;

interface Setup {
  values?: Partial<GoalFieldValues>;
  errors?: Partial<Record<keyof GoalFieldValues, string>>;
}

const useForm = ({ values, errors = {} }: Setup) => {
  const form = useFormik({ initialValues: { ...EMPTY, ...values }, validate: () => errors, onSubmit: () => {} });
  useEffect(() => {
    held = form.values;
  });
  return form;
};

function Target({ withDeadline = true, ...setup }: Setup & { withDeadline?: boolean }) {
  const form = useForm(setup);
  const partsField = useGoalPartsField(undefined, (amount) => void form.setFieldValue("targetAmount", amount));
  return <GoalTargetStep form={form} partsField={partsField} withDeadline={withDeadline} formatCurrency={money} />;
}

function Look({ storedIcon, ...setup }: Setup & { storedIcon?: string }) {
  return <GoalLookStep form={useForm(setup)} storedIcon={storedIcon} notesPlaceholder="Why it matters" />;
}

beforeAll(async () => {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});

describe("the amount", () => {
  it("is kept as a number, a comma for the cents included, and as nothing once cleared", () => {
    render(<Target />);
    const amount = screen.getByLabelText(/^Target amount/);
    fireEvent.change(amount, { target: { value: "1500,50" } });
    expect(held.targetAmount).toBe(1500.5);
    fireEvent.change(amount, { target: { value: "" } });
    expect(held.targetAmount).toBe("");
  });

  it("in parts: the parts take its place, and the target is what they come to at most", async () => {
    render(<Target />);
    await userEvent.click(screen.getByRole("button", { name: "Parts" }));
    expect(screen.queryByLabelText(/^Target amount/)).toBeNull();

    fireEvent.change(screen.getByLabelText("Part 1: what for"), { target: { value: "House" } });
    fireEvent.change(screen.getByLabelText("Part 1: from"), { target: { value: "150" } });
    fireEvent.change(screen.getByLabelText("Part 1: to"), { target: { value: "200" } });
    await userEvent.click(screen.getByRole("button", { name: "Another part" }));
    fireEvent.change(screen.getByLabelText("Part 2: what for"), { target: { value: "Lift" } });
    fireEvent.change(screen.getByLabelText("Part 2: to"), { target: { value: "90.50" } });
    // 200 + 90.50; at least 150 + 90.50, the lift having one figure only.
    expect(held.targetAmount).toBe(290.5);
    expect(screen.getByText("€240.50 – €290.50")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "One amount" }));
    expect(screen.getByLabelText(/^Target amount/)).toHaveValue("290.5");
  });

  it("says what is wrong only once the field was left", async () => {
    render(<Target errors={{ targetAmount: "validation.required" }} />);
    const amount = screen.getByLabelText(/^Target amount/);
    fireEvent.change(amount, { target: { value: "0" } });
    expect(amount).not.toBeInvalid();
    fireEvent.blur(amount);
    await vi.waitFor(() => expect(amount).toBeInvalid());
    expect(screen.getByText("This field is required")).toBeInTheDocument();
  });
});

describe("when it is for", () => {
  it("a goal has a deadline and a day to start putting money in, and no period", () => {
    render(<Target values={{ deadline: "2027-06-15" }} />);
    expect(screen.getByLabelText(/^Deadline/)).toHaveTextContent("15");
    expect(screen.getByLabelText(/^Deadline/)).toHaveTextContent("2027");
    expect(screen.getByText("I'll start putting money in from (optional)")).toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: /Period/ })).toBeNull();
  });

  it("an investment has a period, and neither a deadline nor parts", async () => {
    render(<Target withDeadline={false} />);
    expect(screen.queryByText("Deadline")).toBeNull();
    expect(screen.queryByRole("button", { name: "Parts" })).toBeNull();
    expect(screen.queryByText("I'll start putting money in from (optional)")).toBeNull();
    await pickFrom(screen.getByRole("combobox", { name: /Period/ }), "Yearly");
    expect(held.targetPeriod).toBe("yearly");
  });
});

describe("how it looks", () => {
  it("a tapped icon is chosen, another takes its place, and a second tap takes it off", async () => {
    render(<Look />);
    await userEvent.click(screen.getByRole("button", { name: "🚗" }));
    expect(held.icon).toBe("🚗");
    await userEvent.click(screen.getByRole("button", { name: "🏠" }));
    expect(screen.getByRole("button", { name: "🚗" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: "🏠" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(screen.getByRole("button", { name: "🏠" }));
    expect(held.icon).toBe("");
  });

  it("an icon of one's own is one picture, however many were pasted", () => {
    render(<Look />);
    fireEvent.change(screen.getByLabelText(/^Icon/), { target: { value: "👨‍👩‍👧🏠" } });
    expect(held.icon).toBe("👨‍👩‍👧");
  });

  it("a letter is refused as it is typed", async () => {
    render(<Look errors={{ icon: "validation.iconOnlyOne" }} />);
    expect(screen.getByLabelText(/^Icon/)).not.toBeInvalid();
    fireEvent.change(screen.getByLabelText(/^Icon/), { target: { value: "car" } });
    expect(held.icon).toBe("c");
    await vi.waitFor(() => expect(screen.getByLabelText(/^Icon/)).toBeInvalid());
  });

  it("an old icon that is text stays as it is, and asks for a picture once touched", async () => {
    render(<Look values={{ icon: "CAR" }} storedIcon="CAR" />);
    const ask = "This icon is text — put one emoji in its place.";
    expect(screen.getByLabelText(/^Icon/)).toHaveValue("CAR");
    expect(screen.queryByText(ask)).toBeNull();
    fireEvent.blur(screen.getByLabelText(/^Icon/));
    expect(await screen.findByText(ask)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "🚗" }));
    expect(screen.queryByText(ask)).toBeNull();
  });

  it("one colour at a time, and the notes count their letters", async () => {
    render(<Look />);
    expect(screen.getByRole("button", { name: "#3B82F6" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(screen.getByRole("button", { name: "#10B981" }));
    expect(held.color).toBe("#10B981");
    expect(screen.getByRole("button", { name: "#3B82F6" })).toHaveAttribute("aria-pressed", "false");

    expect(screen.getByText("0 / 300")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Notes"), { target: { value: "Summer" } });
    expect(held.notes).toBe("Summer");
    expect(screen.getByText("6 / 300")).toBeInTheDocument();
  });
});

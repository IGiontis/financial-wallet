import { beforeAll, describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import i18n from "../../i18n";
import { LoanTermsStep } from "./LoanTermsStep";
import { useLoanTerms } from "./useLoanTerms";

function Step() {
  const loan = useLoanTerms(undefined, 1200);
  return <LoanTermsStep loan={loan} total={loan.instalment * 12} interest={0} />;
}

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

describe("the loan's step", () => {
  it("asks the figures only after «yes», says a term is missing, then shows what each month costs", async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Step />
      </QueryClientProvider>,
    );
    expect(document.querySelector("#debt-term")).toBeNull();
    await userEvent.click(screen.getByRole("radio", { name: new RegExp(i18n.t("debts.addWizard.interestYes")) }));
    expect(screen.getByText(i18n.t("debts.addWizard.noTermNote"))).toBeInTheDocument();
    await userEvent.type(document.querySelector("#debt-term")!, "12");
    expect(screen.queryByText(i18n.t("debts.addWizard.noTermNote"))).toBeNull();
    expect(screen.getByText(/100[.,]00/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: i18n.t("debts.rateFloating") }));
    expect(document.querySelector("#debt-base")).not.toBeNull();
    expect(document.querySelector("#debt-rate")).toBeNull();
  });
});

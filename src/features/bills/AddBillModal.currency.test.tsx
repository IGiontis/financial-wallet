import { beforeAll, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../i18n";
import { moneyAt } from "../../test/moneyAt";
import type { Bill, Category, CreateBillDTO } from "../../shared/types/IndexTypes";
import AddBillModal from "./AddBillModal";
import { saveButton, toStep } from "./billWizardTest";

vi.mock("../../shared/hooks/useCurrencyConverter", () => ({ useCurrencyConverter: () => moneyAt(0.85) }));
vi.mock("../transactions/hooks/useTransactions", () => ({ useCreateCategoryScope: () => ({ mutateAsync: vi.fn() }) }));

const categories = [{ id: "c1", name: "Electricity", type: "expense", icon: "⚡", userId: "u1" }] as unknown as Category[];
// 60.02 € is shown as £51.02, and £51.02 alone would come back as 60.02; 60.03 € is £51.03, which comes back as 60.04.
const bill = { id: "b1", userId: "u1", name: "Electricity", amount: 60.03, categoryId: "c1", frequency: "monthly", dueDay: 5, isActive: true, anchorDate: new Date(2025, 0, 1), createdAt: new Date(2025, 0, 1), updatedAt: new Date(2025, 0, 1) } as Bill;

beforeAll(async () => {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});

it("a bill in euro renamed by someone who looks at pounds keeps its amount to the cent", async () => {
  expect(moneyAt(0.85).convertToBase(51.03)).toBe(60.04);
  const saved: CreateBillDTO[] = [];
  render(<AddBillModal isOpen onClose={() => {}} categories={categories} bill={bill} onSubmit={async (data) => void saved.push(data)} />);
  await userEvent.type(screen.getByLabelText(/^Name/), " (home)");
  await toStep(5);
  await userEvent.click(saveButton()!);
  expect(saved).toMatchObject([{ name: "Electricity (home)", amount: 60.03 }]);
});

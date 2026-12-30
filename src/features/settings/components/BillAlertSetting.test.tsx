import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../../i18n";
import BillAlertSetting from "./BillAlertSetting";
import { billAlerts } from "../../bills/billAlerts";
import { computeBillStatus } from "../../bills/billsUtils";
import type { Bill, BillWithStatus } from "../../../shared/types/IndexTypes";

// The popup's settings: nothing is written until «Save», and «Save» first says what changes.

/** `account`: what another device has made of a key since this one read it. A change is made on that, when there is one. */
const settings = vi.hoisted(() => ({ values: {} as Record<string, unknown>, account: {} as Record<string, unknown>, writes: [] as [string, unknown][] }));
vi.mock("../../../shared/hooks/useWorkspaceSetting", () => ({
  useWorkspace: () => ({ isSuccess: true }),
  useWorkspaceSetting: (key: string, initial: unknown) => {
    const held = key in settings.values ? settings.values[key] : initial;
    return [held, (next: unknown) => settings.writes.push([key, typeof next === "function" ? next(settings.account[key] ?? held) : next])];
  },
}));
// 28 October: electricity late since the 10th, water due the 30th.
const NOW = new Date(2026, 9, 28, 10);
const bill = (id: string, name: string, dueDay: number) =>
  ({ id, userId: "u", name, amount: 60, categoryId: "c", frequency: "monthly", dueDay, isActive: true, createdAt: new Date(2026, 9, 1), updatedAt: new Date(2026, 9, 1) }) as Bill;
const BILLS = vi.hoisted(() => ({ list: [] as BillWithStatus[] }));
vi.mock("../../bills/useBills", () => ({ useBills: () => ({ data: BILLS.list }) }));
vi.mock("react-toastify", () => ({ toast: { success: vi.fn() } }));

beforeAll(async () => {
  window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  BILLS.list = [bill("power", "ΔΕΗ", 10), bill("water", "Νερό", 30)].map((b) => computeBillStatus(b, [], NOW));
  await i18n.changeLanguage("en");
});
afterAll(() => vi.useRealTimers());
beforeEach(() => {
  settings.values = {};
  settings.writes = [];
  settings.account = {};
});

const renderSetting = () =>
  render(
    <MemoryRouter>
      <BillAlertSetting />
    </MemoryRouter>,
  );

/** Opens a `SelectField` and picks one of its options. */
const pickFrom = async (field: HTMLElement, option: string) => {
  await userEvent.click(field);
  await userEvent.click(screen.getByRole("option", { name: option }));
};
const forAll = () => screen.getByRole("combobox", { name: "How early, for all" });
const reachOf = (name: string) => screen.getByRole("combobox", { name: `How early: ${name}` });

describe("what «don't show again» hid", () => {
  it("says which payments are hidden, keeps the popup on, and shows them again on a tap", async () => {
    settings.values = { "bill-alerts-seen": billAlerts(BILLS.list, NOW).map((a) => a.key) };
    renderSetting();
    expect(screen.getByRole("switch")).toBeChecked();
    expect(screen.getByText(/You've hidden 2 payments \(ΔΕΗ, Νερό\) until a new one comes\./)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Show them again" }));
    expect(settings.writes).toEqual([["bill-alerts-seen", []]]);
  });

  it("shows again the ones named, not one put away on the phone since", async () => {
    const hidden = billAlerts(BILLS.list, NOW).map((a) => a.key);
    settings.values = { "bill-alerts-seen": hidden };
    settings.account = { "bill-alerts-seen": [...hidden, "gas|2026-10-31|due"] };
    renderSetting();
    await userEvent.click(screen.getByRole("button", { name: "Show them again" }));
    expect(settings.writes).toEqual([["bill-alerts-seen", ["gas|2026-10-31|due"]]]);
  });

  it("says nothing when nothing is hidden", () => {
    renderSetting();
    expect(screen.queryByText(/You've hidden/)).toBeNull();
  });
});

describe("the bills popup's settings", () => {
  it("starts on one reach for all, with nothing saved", () => {
    renderSetting();
    expect(screen.getByRole("button", { name: "Same for all" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Per bill" })).toHaveAttribute("aria-pressed", "false");
    expect(forAll()).toHaveTextContent("5 days before");
  });

  it("writes nothing as it is changed, and Save and Revert wait for a change", async () => {
    renderSetting();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Revert" })).toBeDisabled();
    await pickFrom(forAll(), "1 month before");
    expect(settings.writes).toEqual([]);
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
  });

  it("lists what changes before saving, and saves only on yes", async () => {
    renderSetting();
    await pickFrom(forAll(), "1 month before");
    await userEvent.click(screen.getByRole("checkbox", { name: "Νερό" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));

    const list = within(screen.getByRole("dialog")).getByRole("list", { name: "Save these changes?" });
    expect(within(list).getAllByRole("listitem").map((item) => item.textContent)).toEqual(["Same for all5 days before → 1 month before", "Νερόshown → not shown"]);
    expect(settings.writes).toEqual([]);

    await userEvent.click(within(screen.getByRole("dialog")).getAllByRole("button", { name: "Save" }).at(-1)!);
    expect(settings.writes).toEqual([
      ["bill-alerts-reach", "1m"],
      ["bill-alerts-off", ["water"]],
    ]);
  });

  it("changes the bills touched here, and leaves the phone's choices for others", async () => {
    settings.values = { "bill-alerts-scope": "bill", "bill-alerts-by-bill": { power: "1m" }, "bill-alerts-off": [] };
    settings.account = { "bill-alerts-by-bill": { power: "1m", gas: "6m" }, "bill-alerts-off": ["gas"] };
    renderSetting();
    await pickFrom(reachOf("ΔΕΗ"), "2 months before");
    await userEvent.click(screen.getByRole("checkbox", { name: "Νερό" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await userEvent.click(within(screen.getByRole("dialog")).getAllByRole("button", { name: "Save" }).at(-1)!);
    expect(settings.writes).toEqual([
      ["bill-alerts-by-bill", { gas: "6m", power: "2m" }],
      ["bill-alerts-off", ["gas", "water"]],
    ]);
  });

  it("puts every change back with Revert; until then what the phone writes waits", async () => {
    renderSetting();
    const inUse = () => document.querySelector("[data-form-in-use]") !== null;
    expect(inUse()).toBe(false);
    await userEvent.click(screen.getByRole("checkbox", { name: "ΔΕΗ" }));
    expect(screen.getByRole("checkbox", { name: "ΔΕΗ" })).not.toBeChecked();
    expect(inUse()).toBe(true);
    await userEvent.click(screen.getByRole("button", { name: "Revert" }));
    expect(inUse()).toBe(false);
    expect(screen.getByRole("checkbox", { name: "ΔΕΗ" })).toBeChecked();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    expect(settings.writes).toEqual([]);
  });

  it("into per bill from one for all, every bill starts at the one for all — not at what it was once set to", async () => {
    settings.values = { "bill-alerts-scope": "all", "bill-alerts-reach": "3d", "bill-alerts-by-bill": { power: "6m" } };
    renderSetting();
    await userEvent.click(screen.getByRole("button", { name: "Per bill" }));
    expect(reachOf("ΔΕΗ")).toHaveTextContent("3 days before");
    expect(reachOf("Νερό")).toHaveTextContent("3 days before");
    // The tab alone moves no bill: nothing to save, nothing to revert.
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Revert" })).toBeDisabled();
  });

  it("from per bill back to one for all counts when a bill had its own reach", async () => {
    settings.values = { "bill-alerts-scope": "bill", "bill-alerts-reach": "5d", "bill-alerts-by-bill": { power: "1m" } };
    renderSetting();
    await userEvent.click(screen.getByRole("button", { name: "Same for all" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(within(screen.getByRole("dialog")).getAllByRole("listitem").map((item) => item.textContent)).toEqual(["How early to show themPer bill → Same for all"]);
  });

  it("saved per bill already, back and forth finds each bill's own again", async () => {
    settings.values = { "bill-alerts-scope": "bill", "bill-alerts-reach": "3d", "bill-alerts-by-bill": { power: "6m" } };
    renderSetting();
    await userEvent.click(screen.getByRole("button", { name: "Same for all" }));
    await userEvent.click(screen.getByRole("button", { name: "Per bill" }));
    expect(reachOf("ΔΕΗ")).toHaveTextContent("6 months before");
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("per bill: each its own reach, starting from the one for all, said by name in the confirmation", async () => {
    settings.values = { "bill-alerts-reach": "3d" };
    renderSetting();
    await userEvent.click(screen.getByRole("button", { name: "Per bill" }));
    expect(reachOf("ΔΕΗ")).toHaveTextContent("3 days before");
    await pickFrom(reachOf("ΔΕΗ"), "2 months before");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    const items = within(screen.getByRole("dialog")).getAllByRole("listitem").map((item) => item.textContent);
    expect(items).toEqual(["How early to show themSame for all → Per bill", "ΔΕΗ3 days before → 2 months before"]);
  });
});

// The settings name what the popup would hide on the app's one day (`useToday`): left open overnight, on the new one.
describe("the settings left open overnight", () => {
  afterAll(() => vi.setSystemTime(NOW));

  it("on a one-day reach: the water joins the hidden ones on the 29th, the day before it is due", () => {
    settings.values = { "bill-alerts-reach": "1d", "bill-alerts-seen": billAlerts(BILLS.list, NOW).map((a) => a.key) };
    renderSetting();
    // The 28th: the water (due the 30th) is two days off, past a day's reach.
    expect(screen.getByText("You've hidden 1 payment (ΔΕΗ) until a new one comes.")).toBeInTheDocument();
    act(() => {
      vi.setSystemTime(new Date(2026, 9, 29, 9));
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(screen.getByText("You've hidden 2 payments (ΔΕΗ, Νερό) until a new one comes.")).toBeInTheDocument();
  });
});

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { toast } from "react-toastify";
import i18n from "../../../i18n";
import { DataReadyContext } from "../../../shared/hooks/useDataReady";
import DownloadFirst from "./DownloadFirst";
import DownloadSection from "./DownloadSection";

const io = vi.hoisted(() => ({
  accountData: vi.fn(),
  deliverFile: vi.fn(),
  onPhone: vi.fn(() => false),
}));
vi.mock("../download/accountData", () => ({ accountData: io.accountData }));
vi.mock("../../../shared/utils/deliverFile", () => ({ deliverFile: io.deliverFile, onPhone: io.onPhone }));
vi.mock("../../transactions/hooks/useTransactions", () => ({ useCategories: () => ({ data: [] }) }));
vi.mock("../../../shared/hooks/useCurrencyConverter", () => ({ useCurrencyConverter: () => ({ baseCurrency: "EUR" }) }));
vi.mock("../../../shared/hooks/useAuth", () => ({ useAuth: () => ({ currentUser: { uid: "u1" } }) }));
vi.mock("react-toastify", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const show = (ui: React.ReactNode, ready = true) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <DataReadyContext.Provider value={ready}>{ui}</DataReadyContext.Provider>
    </QueryClientProvider>,
  );
const all = () => screen.getByRole("button", { name: "My data in Excel" });

beforeAll(async () => {
  await i18n.changeLanguage("en");
});
beforeEach(() => {
  vi.clearAllMocks();
  io.accountData.mockResolvedValue({ profile: null, transactions: [], categories: [], bills: [], billPayments: [], investmentGoals: [], investmentContributions: [], debts: [], debtPayments: [], businessEntries: [] });
  io.deliverFile.mockResolvedValue("downloaded");
});

describe("the download", () => {
  it("gives everything as one Excel file, read only when it is pressed", async () => {
    show(<DownloadSection />);
    expect(io.accountData).not.toHaveBeenCalled();
    await userEvent.click(all());
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("The file was downloaded."));
    expect(io.accountData).toHaveBeenCalledExactlyOnceWith("u1");
    expect(io.deliverFile).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ type: expect.stringContaining("spreadsheetml") }), expect.stringMatching(/^myfiwallet-\d{4}-\d\d-\d\d\.xlsx$/), "Download my data", false);
  });

  it("says so when the file could not be made, and works on the next press", async () => {
    io.accountData.mockRejectedValueOnce(new Error("no answer"));
    show(<DownloadSection />);
    await userEvent.click(all());
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("The file could not be made. Try again with a connection."));
    expect(io.deliverFile).not.toHaveBeenCalled();
    await userEvent.click(all());
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
  });

  it("on a phone whose share sheet wants its own tap, keeps the made file for it", async () => {
    io.onPhone.mockReturnValue(true);
    io.deliverFile.mockRejectedValueOnce(new DOMException("late", "NotAllowedError")).mockResolvedValueOnce("shared");
    show(<DownloadSection />);
    await userEvent.click(all());
    await waitFor(() => expect(all()).toHaveAccessibleDescription("Ready. Tap again to save it."));
    expect(toast.error).not.toHaveBeenCalled();
    await userEvent.click(all());
    await waitFor(() => expect(io.deliverFile).toHaveBeenCalledTimes(2));
    expect(io.accountData).toHaveBeenCalledTimes(1);
    expect(io.deliverFile.mock.calls[1][3]).toBe(true);
    expect(all()).toHaveAccessibleDescription("Transactions, bills, goals, debts, banks, income: a sheet for each");
    // Shared, not downloaded: the phone's own sheet has said where it went.
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("waits for the account's data", () => {
    show(<DownloadSection />, false);
    expect(all()).toBeDisabled();
  });
});

it("before everything is deleted, offers the whole of it", async () => {
  show(<DownloadFirst />);
  await userEvent.click(screen.getByRole("button", { name: "Keep a copy first" }));
  await waitFor(() => expect(io.deliverFile).toHaveBeenCalledTimes(1));
  expect(io.accountData).toHaveBeenCalledExactlyOnceWith("u1");
});

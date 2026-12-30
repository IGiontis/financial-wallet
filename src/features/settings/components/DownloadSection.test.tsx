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
  getTransactions: vi.fn(),
  accountDataFile: vi.fn(),
  deliverFile: vi.fn(),
  onPhone: vi.fn(() => false),
}));
vi.mock("../../../firebase/firestore", () => ({ getTransactions: io.getTransactions, getCategories: vi.fn(async () => []) }));
vi.mock("../download/accountData", () => ({ accountDataFile: io.accountDataFile }));
vi.mock("../../../shared/utils/deliverFile", () => ({ deliverFile: io.deliverFile, onPhone: io.onPhone }));
vi.mock("../../../shared/hooks/useWorkspaceSetting", () => ({ useWorkspaceSetting: (_: string, initial: unknown) => [initial, vi.fn()], useWorkspaceMissing: () => false, workspaceKeys: { all: (uid: string) => ["workspace", uid] } }));
vi.mock("../../../shared/hooks/useCurrencyConverter", () => ({ useCurrencyConverter: () => ({ baseCurrency: "EUR" }) }));
vi.mock("../../../shared/hooks/useAuth", () => ({ useAuth: () => ({ currentUser: { uid: "u1" } }) }));
vi.mock("react-toastify", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const day = new Date(2026, 11, 18);
const record = (id: string, over = {}) => ({ id, userId: "u1", amount: 5, type: "expense", categoryId: "c", date: day, createdAt: day, updatedAt: day, description: id, ...over });
const held = [record("a"), record("b"), record("out", { transferId: "x", transferPart: "out" }), record("in", { transferId: "x", transferPart: "in", type: "income" })];

const show = (ui: React.ReactNode, { transactions, ready = true }: { transactions?: object[]; ready?: boolean } = {}) => {
  const client = new QueryClient();
  if (transactions) client.setQueryData(["transactions", "u1"], transactions);
  return render(
    <QueryClientProvider client={client}>
      <DataReadyContext.Provider value={ready}>{ui}</DataReadyContext.Provider>
    </QueryClientProvider>,
  );
};
const sheet = () => screen.getByRole("button", { name: "Transactions for Excel" });
const all = () => screen.getByRole("button", { name: "All my data" });

beforeAll(async () => {
  await i18n.changeLanguage("en");
});
beforeEach(() => {
  vi.clearAllMocks();
  io.getTransactions.mockResolvedValue(held);
  io.accountDataFile.mockResolvedValue(new Blob(["{}"], { type: "application/json" }));
  io.deliverFile.mockResolvedValue("downloaded");
});

describe("the two downloads", () => {
  it("counts the rows the sheet will have, without reading a thing", () => {
    show(<DownloadSection />, { transactions: held });
    // The transfer's two halves are one row.
    expect(sheet()).toHaveAccessibleDescription("3 records, one on each row");
    expect(io.getTransactions).not.toHaveBeenCalled();
    expect(io.accountDataFile).not.toHaveBeenCalled();
  });

  it("gives the transactions as a sheet, and the rest as one file", async () => {
    show(<DownloadSection />, { transactions: held });
    await userEvent.click(sheet());
    expect(io.deliverFile).toHaveBeenLastCalledWith(expect.objectContaining({ type: expect.stringContaining("spreadsheetml") }), expect.stringMatching(/^myfiwallet-transactions-\d{4}-\d\d-\d\d\.xlsx$/), "Download my data", false);
    expect(toast.success).toHaveBeenCalledWith("The file was downloaded.");
    await userEvent.click(all());
    expect(io.accountDataFile).toHaveBeenCalledExactlyOnceWith("u1");
    expect(io.deliverFile).toHaveBeenLastCalledWith(expect.objectContaining({ type: "application/json" }), expect.stringMatching(/^myfiwallet-data-\d{4}-\d\d-\d\d\.json$/), "Download my data", false);
  });

  it("says so when the file could not be made, and works on the next press", async () => {
    io.accountDataFile.mockRejectedValueOnce(new Error("no answer"));
    show(<DownloadSection />, { transactions: held });
    await userEvent.click(all());
    expect(toast.error).toHaveBeenCalledWith("The file could not be made. Try again with a connection.");
    expect(io.deliverFile).not.toHaveBeenCalled();
    await userEvent.click(all());
    expect(toast.success).toHaveBeenCalledTimes(1);
  });

  it("on a phone whose share sheet wants its own tap, keeps the made file for it", async () => {
    io.onPhone.mockReturnValue(true);
    io.deliverFile.mockRejectedValueOnce(new DOMException("late", "NotAllowedError")).mockResolvedValueOnce("shared");
    show(<DownloadSection />, { transactions: held });
    await userEvent.click(all());
    await waitFor(() => expect(all()).toHaveAccessibleDescription("Ready. Tap again to save it."));
    expect(toast.error).not.toHaveBeenCalled();
    await userEvent.click(all());
    expect(io.accountDataFile).toHaveBeenCalledTimes(1);
    expect(io.deliverFile).toHaveBeenCalledTimes(2);
    expect(io.deliverFile.mock.calls[1][3]).toBe(true);
    expect(all()).toHaveAccessibleDescription("Transactions, bills, goals, debts, banks, in one file");
    // Shared, not downloaded: the phone's own sheet has said where it went.
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("waits for the account's data, and has no sheet to give without transactions", () => {
    const { unmount } = show(<DownloadSection />, { ready: false });
    expect(sheet()).toBeDisabled();
    expect(all()).toBeDisabled();
    unmount();
    show(<DownloadSection />, { transactions: [] });
    expect(sheet()).toBeDisabled();
    expect(sheet()).toHaveAccessibleDescription("You have no transactions yet");
    expect(all()).toBeEnabled();
  });
});

it("before everything is deleted, offers the whole of it", async () => {
  show(<DownloadFirst />);
  await userEvent.click(screen.getByRole("button", { name: "Keep a copy first" }));
  expect(io.accountDataFile).toHaveBeenCalledExactlyOnceWith("u1");
  expect(io.deliverFile).toHaveBeenCalledTimes(1);
});

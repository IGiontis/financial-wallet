import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";
import { useDownload } from "./useDownload";
import { resetWorkspaceDeviceCache, useWorkspaceSetting } from "../../../shared/hooks/useWorkspaceSetting";

const io = vi.hoisted(() => ({ accountData: vi.fn(), deliverFile: vi.fn(), sheets: vi.fn((_data: object) => []) }));
vi.mock("../../../firebase/firestore", () => ({ getUser: () => new Promise(() => {}), saveWorkspaceValue: vi.fn() }));
vi.mock("./accountData", () => ({ accountData: io.accountData }));
vi.mock("../../../shared/utils/deliverFile", () => ({ deliverFile: io.deliverFile, onPhone: () => false }));
vi.mock("./accountSheets", () => ({ accountSheets: io.sheets }));
vi.mock("../../../shared/hooks/useCurrencyConverter", () => ({ useCurrencyConverter: () => ({ baseCurrency: "EUR" }) }));
vi.mock("../../transactions/hooks/useTransactions", () => ({ useCategories: () => ({ data: [] }) }));
vi.mock("../../../shared/hooks/useAuth", () => ({ useAuth: () => ({ currentUser: { uid: "u1" } }) }));
vi.mock("react-toastify", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

it("puts in the file what was changed here and not sent yet, beside the rest of the account's", async () => {
  io.accountData.mockResolvedValue({ profile: { id: "u1", workspace: { "planner-incomes": [], theme: "x" } } });
  io.deliverFile.mockResolvedValue("downloaded");
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
  const { result } = renderHook(() => ({ ...useDownload(), incomes: useWorkspaceSetting<{ id: string }[]>("planner-incomes", []) }), { wrapper });
  act(() => result.current.incomes[1]((list) => [...list, { id: "salary" }]));
  await act(async () => result.current.download());
  await waitFor(() => expect(io.sheets).toHaveBeenCalled());
  expect(io.sheets.mock.calls[0][0]).toMatchObject({ profile: { workspace: { "planner-incomes": [{ id: "salary" }], theme: "x" } } });
  resetWorkspaceDeviceCache();
  localStorage.clear();
  vi.clearAllMocks();
});

it("makes one file however often it is pressed while making it", async () => {
  let read: (data: object) => void = () => {};
  io.accountData.mockReturnValue(new Promise((resolve) => (read = resolve)));
  io.deliverFile.mockResolvedValue("downloaded");
  const { result } = renderHook(() => useDownload());
  act(() => {
    result.current.download();
    result.current.download();
  });
  expect(result.current.making).toBe(true);
  await waitFor(() => expect(io.accountData).toHaveBeenCalled());
  await act(async () => read({}));
  await waitFor(() => expect(result.current.making).toBe(false));
  expect(io.accountData).toHaveBeenCalledTimes(1);
  expect(io.deliverFile).toHaveBeenCalledTimes(1);
  expect(result.current.ready).toBe(false);
});

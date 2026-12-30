import { act, renderHook, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { useDownload } from "./useDownload";

const io = vi.hoisted(() => ({ accountData: vi.fn(), deliverFile: vi.fn() }));
vi.mock("./accountData", () => ({ accountData: io.accountData }));
vi.mock("../../../shared/utils/deliverFile", () => ({ deliverFile: io.deliverFile, onPhone: () => false }));
vi.mock("./accountSheets", () => ({ accountSheets: () => [] }));
vi.mock("../../../shared/hooks/useCurrencyConverter", () => ({ useCurrencyConverter: () => ({ baseCurrency: "EUR" }) }));
vi.mock("../../transactions/hooks/useTransactions", () => ({ useCategories: () => ({ data: [] }) }));
vi.mock("../../../shared/hooks/useAuth", () => ({ useAuth: () => ({ currentUser: { uid: "u1" } }) }));
vi.mock("react-toastify", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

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

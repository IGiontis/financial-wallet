import { act, renderHook, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { useDownload } from "./useDownload";

const io = vi.hoisted(() => ({ accountDataFile: vi.fn(), deliverFile: vi.fn() }));
vi.mock("../../../firebase/firestore", () => ({ getTransactions: vi.fn(async () => []) }));
vi.mock("./accountData", () => ({ accountDataFile: io.accountDataFile }));
vi.mock("../../../shared/utils/deliverFile", () => ({ deliverFile: io.deliverFile, onPhone: () => false }));
vi.mock("../../../shared/hooks/useWorkspaceSetting", () => ({ useWorkspaceSetting: (_: string, initial: unknown) => [initial] }));
vi.mock("../../../shared/hooks/useCurrencyConverter", () => ({ useCurrencyConverter: () => ({ baseCurrency: "EUR" }) }));
vi.mock("../../transactions/hooks/useTransactions", () => ({ useCategories: () => ({ data: [] }) }));
vi.mock("../../../shared/hooks/useAuth", () => ({ useAuth: () => ({ currentUser: { uid: "u1" } }) }));
vi.mock("react-toastify", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

it("makes one file however often it is pressed while making it", async () => {
  let made: (blob: Blob) => void = () => {};
  io.accountDataFile.mockReturnValue(new Promise((resolve) => (made = resolve)));
  io.deliverFile.mockResolvedValue("downloaded");
  const { result } = renderHook(() => useDownload());
  act(() => {
    result.current.download("all");
    result.current.download("all");
    result.current.download("sheet");
  });
  expect(result.current.making).toBe("all");
  await act(async () => made(new Blob(["{}"])));
  await waitFor(() => expect(result.current.making).toBeUndefined());
  expect(io.accountDataFile).toHaveBeenCalledTimes(1);
  expect(io.deliverFile).toHaveBeenCalledTimes(1);
  expect(result.current.ready).toBeUndefined();
});

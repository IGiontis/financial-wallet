import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import i18n from "../../i18n";
import { LanguageSync } from "./LanguageSync";

const getUser = vi.hoisted(() => vi.fn());
const auth = vi.hoisted(() => ({ currentUser: null as { uid: string } | null }));
vi.mock("../../firebase/firestore", () => ({ getUser }));
vi.mock("../../shared/hooks/useAuth", () => ({ useAuth: () => auth }));

const show = () => render(<QueryClientProvider client={new QueryClient()}><LanguageSync /></QueryClientProvider>);

beforeEach(async () => {
  auth.currentUser = { uid: "u1" };
  getUser.mockReset();
  await i18n.changeLanguage("en");
});

describe("the language saved on the account", () => {
  it("is put on a device that reads another", async () => {
    getUser.mockResolvedValue({ locale: "el" });
    show();
    await waitFor(() => expect(i18n.resolvedLanguage).toBe("el"));
  });

  it("«en-US» of an older account is the English it already has", async () => {
    const change = vi.spyOn(i18n, "changeLanguage");
    getUser.mockResolvedValue({ locale: "en-US" });
    show();
    await waitFor(() => expect(getUser).toHaveBeenCalledWith("u1"));
    await new Promise((done) => setTimeout(done, 20));
    expect(change).not.toHaveBeenCalled();
    change.mockRestore();
  });

  it("is not asked for when nobody is signed in", () => {
    auth.currentUser = null;
    show();
    expect(getUser).not.toHaveBeenCalled();
  });
});

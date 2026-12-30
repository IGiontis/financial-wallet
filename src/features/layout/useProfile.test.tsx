import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { toast } from "react-toastify";
import i18n from "../../i18n";
import { useProfile, useSignOut } from "./useProfile";

vi.mock("react-toastify", () => ({ toast: { error: vi.fn() } }));

// Who the menu says is signed in: the name, the two letters, and whether it is known yet.

const auth = vi.hoisted(() => ({ user: null as null | Record<string, unknown> }));
vi.mock("../../shared/hooks/useAuth", () => ({ useAuth: () => ({ currentUser: auth.user }) }));
const store = vi.hoisted(() => ({ getUser: vi.fn() }));
vi.mock("../../firebase/firestore", () => store);
const signOut = vi.hoisted(() => ({ signOutToDemo: vi.fn() }));
vi.mock("../../firebase/auth", () => signOut);
const settings = vi.hoisted(() => ({ sendWorkspaceNow: vi.fn() }));
vi.mock("../../shared/hooks/useWorkspaceSetting", () => settings);
vi.mock("../../shared/hooks/useCurrencyConverter", () => ({ exchangeRateKeys: { user: (uid: string) => ["userCurrency", uid] } }));

const EMAIL = "maria.papa@example.test";
const signedIn = (provider: "password" | "google.com", displayName: string | null = null) => ({ uid: "u1", email: EMAIL, displayName, providerData: [{ providerId: provider }] });

const profile = async (document: Record<string, unknown> | null) => {
  store.getUser.mockResolvedValue(document);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { result } = renderHook(useProfile, { wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
  await waitFor(() => expect(result.current.loaded).toBe(true));
  return result.current;
};

beforeEach(() => {
  auth.user = signedIn("password");
  store.getUser.mockReset();
  signOut.signOutToDemo.mockReset().mockResolvedValue(undefined);
});

describe("the name and its letters", () => {
  it.each([
    ["the name set in Settings, first and last word", { displayName: " Maria  Eleni Papa ", firstName: "Sofia", lastName: "Doe" }, "Maria Eleni Papa", "MP"],
    ["one word, one letter", { displayName: "Μαράκι", firstName: "Sofia", lastName: "Doe" }, "Μαράκι", "Μ"],
    ["the username, with the letters of the real name", { username: "maria_p", firstName: "maria", lastName: "papa" }, "maria_p", "MP"],
    ["no last name", { username: "maria_p", firstName: "Maria" }, "maria_p", "M"],
    ["nothing on record: the email", {}, "maria.papa", "M"],
  ])("%s", async (_what, document, displayName, initials) => {
    expect(await profile(document)).toMatchObject({ displayName, initials, email: EMAIL, signedIn: true, isGoogle: false });
  });

  it("an emoji for a name is not cut in half", async () => {
    expect((await profile({ displayName: "🦊 Maria" })).initials).toBe("🦊M");
  });

  it("with Google: Google's name, two letters at most", async () => {
    auth.user = signedIn("google.com", "Maria Eleni Papa");
    expect(await profile({ username: "abcdef" })).toMatchObject({ displayName: "Maria Eleni Papa", initials: "ME", isGoogle: true });
  });

  it("with Google, a name set in Settings still comes first", async () => {
    auth.user = signedIn("google.com", "Maria Eleni Papa");
    expect(await profile({ displayName: "Mary" })).toMatchObject({ displayName: "Mary", initials: "M" });
  });
});

describe("whether it is known yet", () => {
  const live = () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return renderHook(useProfile, { wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> }).result;
  };

  it("not while the document is on its way", () => {
    store.getUser.mockReturnValue(new Promise(() => {}));
    expect(live().current.loaded).toBe(false);
  });

  it("yes once it failed: the email's name, rather than waiting for ever", async () => {
    store.getUser.mockRejectedValue(new Error("offline"));
    const result = live();
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.displayName).toBe("maria.papa");
  });

  it("nobody signed in: nothing is read", () => {
    auth.user = null;
    expect(live().current).toMatchObject({ signedIn: false, loaded: true, email: "", displayName: "", initials: "?" });
    expect(store.getUser).not.toHaveBeenCalled();
  });
});

describe("signing out", () => {
  it("goes to the demo; one that fails is said, and the page stays", async () => {
    const { result } = renderHook(useSignOut);
    await result.current();
    expect(signOut.signOutToDemo).toHaveBeenCalledTimes(1);
    // The settings still waiting go while the account still takes them.
    expect(settings.sendWorkspaceNow.mock.invocationCallOrder[0]).toBeLessThan(signOut.signOutToDemo.mock.invocationCallOrder[0]);

    expect(toast.error).not.toHaveBeenCalled();
    signOut.signOutToDemo.mockRejectedValueOnce(new Error("offline"));
    await expect(result.current()).resolves.toBeUndefined();
    expect(toast.error).toHaveBeenCalledExactlyOnceWith(i18n.t("nav.signOutFailed"));
  });
});

import { useState } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { toast } from "react-toastify";
import i18n from "../../i18n";
import { reauthenticate, updateUserEmail, updateUserPassword } from "../../firebase/auth";
import { updateUser } from "../../firebase/firestore";
import { exchangeRateKeys } from "../../shared/hooks/useCurrencyConverter";
import type { User } from "../../shared/types/IndexTypes";
import { PreferencesTab } from "./components/PreferencesTab";
import { ProfileCard } from "./components/ProfileCard";
import { SignInCards } from "./components/SignInCards";
import { usePreferencesForm, useProfileForm } from "./useProfileForms";
import { useSignInForms } from "./useSignInForms";

// The settings' forms with their cards: what each sends, and what is put back when it is refused. The page's own test has the tabs.

vi.mock("../../shared/hooks/useAuth", () => ({ useAuth: () => ({ currentUser: { uid: "u1", email: "me@example.com", displayName: "Google Name" }, loading: false }) }));
vi.mock("../../firebase/firestore", () => ({ updateUser: vi.fn(async () => undefined), getUser: vi.fn() }));
vi.mock("../../firebase/auth", () => ({ reauthenticate: vi.fn(async () => undefined), updateUserEmail: vi.fn(async () => undefined), updateUserPassword: vi.fn(async () => undefined) }));
vi.mock("../../shared/hooks/useCurrencyConverter", () => ({ exchangeRateKeys: { user: (uid: string) => ["user", uid] } }));
vi.mock("./components/BillAlertSetting", () => ({ default: () => null }));
vi.mock("./components/BusinessSetting", () => ({ BusinessSetting: () => null }));

const stored = { id: "u1", firstName: "Maria", lastName: "Pappa", username: "maria", age: 30, city: "Patra", currency: "EUR", locale: "en" } as unknown as User;

function Forms({ googleUser }: { googleUser: boolean }) {
  const [userData, setUserData] = useState<User | null>(stored);
  const held = { uid: "u1", userData, setUserData };
  const profile = useProfileForm(held);
  const prefs = usePreferencesForm(held);
  return (
    <>
      <ProfileCard form={profile} userData={userData} googleUser={googleUser} />
      <PreferencesTab form={prefs} userData={userData} />
      <SignInCards {...useSignInForms()} />
    </>
  );
}

let client: QueryClient;
const show = (googleUser = false) => {
  client = new QueryClient();
  client.setQueryData(exchangeRateKeys.user("u1"), stored);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Forms googleUser={googleUser} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
};
const kept = () => client.getQueryData<User>(exchangeRateKeys.user("u1"));
const button = (name: string) => screen.getByRole("button", { name });
const retype = async (name: RegExp, text: string) => {
  const box = screen.getByRole(name.source.includes("Age") ? "spinbutton" : "textbox", { name });
  await userEvent.clear(box);
  if (text) await userEvent.type(box, text);
};

beforeAll(async () => {
  window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});
beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(toast, "success").mockReturnValue("t");
  vi.spyOn(toast, "error").mockReturnValue("t");
});
afterEach(() => vi.restoreAllMocks());

describe("the profile's form", () => {
  it("sends what changed, takes off what was cleared, and the top bar's copy follows", async () => {
    show();
    await retype(/^First name/, "Eleni");
    await retype(/^City/, "");
    await userEvent.click(button("Save profile"));
    await waitFor(() => expect(updateUser).toHaveBeenCalledOnce());
    expect(vi.mocked(updateUser).mock.calls[0]).toEqual(["u1", { firstName: "Eleni", lastName: "Pappa", displayName: "", username: "maria", age: 30, city: null, country: null }]);
    expect(kept()).toMatchObject({ firstName: "Eleni", lastName: "Pappa" });
    expect(button("Save profile")).toBeDisabled();
  });

  it("refused by the server: says so, and everything is as it was", async () => {
    vi.mocked(updateUser).mockImplementationOnce(() => new Promise((_, refuse) => setTimeout(() => refuse(new Error("no")), 50)));
    show();
    await retype(/^First name/, "Eleni");
    await userEvent.click(button("Save profile"));
    await waitFor(() => expect(kept()?.firstName).toBe("Eleni"));
    await waitFor(() => expect(toast.error).toHaveBeenCalledOnce());
    expect(kept()).toEqual(stored);
    await waitFor(() => expect(screen.getByRole("textbox", { name: /^First name/ })).toHaveValue("Maria"));
  });

  it("a city that is too long says why, and nothing is sent", async () => {
    show();
    const city = screen.getByRole("textbox", { name: /^City/ });
    await userEvent.clear(city);
    await userEvent.click(city);
    await userEvent.paste("a".repeat(101));
    await userEvent.click(button("Save profile"));
    await waitFor(() => expect(city).toHaveClass("is-invalid"));
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("a Google account's name is shown, not asked", () => {
    show(true);
    expect(screen.getByText("Maria Pappa")).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: /^First name/ })).toBeNull();
  });
});

describe("a form with something typed in it", () => {
  const inUse = () => document.querySelectorAll("form[data-form-in-use]").length;

  it("holds back a refresh, each of the four, until it is saved or put back", async () => {
    show();
    expect(document.querySelectorAll("form")).toHaveLength(4);
    expect(inUse()).toBe(0);
    await retype(/^City/, "Volos");
    expect(inUse()).toBe(1);
    await userEvent.click(screen.getByLabelText(/^Currency/));
    await userEvent.click(screen.getByRole("option", { name: /^GBP/ }));
    expect(inUse()).toBe(2);
    await userEvent.type(screen.getByRole("textbox", { name: /^New email/ }), "n");
    expect(inUse()).toBe(3);
    await userEvent.type(document.querySelectorAll<HTMLInputElement>('input[type="password"]')[1], "p");
    expect(inUse()).toBe(4);

    await userEvent.click(button("Save profile"));
    await userEvent.click(button("Save preferences"));
    await waitFor(() => expect(inUse()).toBe(2));
    await userEvent.clear(screen.getByRole("textbox", { name: /^New email/ }));
    await userEvent.clear(document.querySelectorAll<HTMLInputElement>('input[type="password"]')[1]);
    expect(inUse()).toBe(0);
  });
});

describe("the sign-in's forms", () => {
  const fill = async (at: number, text: string) => userEvent.type(document.querySelectorAll<HTMLInputElement>('input[type="password"]')[at], text);

  it("the email changes only after the password is right", async () => {
    vi.mocked(reauthenticate).mockRejectedValueOnce({ code: "auth/wrong-password" });
    show();
    await userEvent.type(screen.getByRole("textbox", { name: /^New email/ }), "new@example.com");
    await fill(0, "sample-old");
    await userEvent.click(button("Update email"));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(i18n.t("errors.wrongPassword")));
    expect(updateUserEmail).not.toHaveBeenCalled();
    await userEvent.click(button("Update email"));
    await waitFor(() => expect(updateUserEmail).toHaveBeenCalledWith("new@example.com"));
  });

  it("a new password must be typed twice the same", async () => {
    show();
    await fill(1, "sample-old");
    await fill(2, "sample-new");
    await fill(3, "sample-ne");
    await userEvent.click(button("Change password"));
    await waitFor(() => expect(document.querySelectorAll("input.is-invalid")).toHaveLength(1));
    expect(updateUserPassword).not.toHaveBeenCalled();
    await fill(3, "w");
    await userEvent.click(button("Change password"));
    await waitFor(() => expect(updateUserPassword).toHaveBeenCalledWith("sample-new"));
  });
});

import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import type { User } from "firebase/auth";
import i18n from "../../i18n";
import { RegisterForm, type RegisterFormProps } from "./RegisterForm";
import type { AuthActions } from "./authActions";

// The sign-up form by itself: what each field refuses, what it hands on, and what a failure says.

vi.mock("../../firebase/auth", () => ({ loginWithEmail: vi.fn(), registerWithEmail: vi.fn(), loginWithGoogle: vi.fn(), sendPasswordReset: vi.fn() }));
const browser = vi.hoisted(() => ({ inApp: false }));
vi.mock("./inAppBrowser", () => ({
  get isInAppBrowser() {
    return browser.inApp;
  },
}));

const registerWithEmail = vi.fn<AuthActions["registerWithEmail"]>();
const loginWithGoogle = vi.fn<AuthActions["loginWithGoogle"]>();
const actions: AuthActions = { loginWithEmail: vi.fn(), registerWithEmail, loginWithGoogle, sendPasswordReset: vi.fn() };
const onSignedIn = vi.fn<RegisterFormProps["onSignedIn"]>();

const renderForm = (props: Partial<RegisterFormProps> = {}) =>
  render(
    <MemoryRouter>
      <RegisterForm actions={actions} onSignedIn={onSignedIn} {...props} />
    </MemoryRouter>,
  );

// Said in words, so no scanner takes it for a real password.
const TYPED = "not-a-real-one";
const GOOD = { "First name": "Maria", "Last name": "Papa", Username: "maria_p", Email: "maria@example.test", Password: TYPED, "Confirm password": TYPED };
const field = (label: string) => screen.getByLabelText(new RegExp(`^${label}`, "i"));
const fill = (over: Partial<Record<keyof typeof GOOD, string>> = {}) => {
  for (const [label, value] of Object.entries({ ...GOOD, ...over })) fireEvent.change(field(label), { target: { value } });
};
const tick = () => userEvent.click(screen.getByRole("checkbox"));
const create = () => userEvent.click(screen.getByRole("button", { name: "Create your account" }));
const google = () => screen.getByRole("button", { name: "Continue with Google" });
const failure = (code: string) => Object.assign(new Error(code), { code });

beforeAll(async () => {
  await i18n.changeLanguage("en");
});
beforeEach(() => {
  browser.inApp = false;
  registerWithEmail.mockReset().mockResolvedValue({ uid: "new-user" } as User);
  loginWithGoogle.mockReset().mockResolvedValue({ uid: "g-user", email: "maria@gmail.test", displayName: "Maria Papa" } as User);
  onSignedIn.mockReset();
});

describe("what the form refuses", () => {
  it("empty: every field is marked and nothing is sent", async () => {
    renderForm();
    await tick();
    await create();
    await waitFor(() => expect(field("First name")).toBeInvalid());
    for (const label of Object.keys(GOOD)) expect(field(label), label).toBeInvalid();
    expect(registerWithEmail).not.toHaveBeenCalled();
  });

  it.each([
    ["First name", "x".repeat(51), "Max 50 characters"],
    ["Username", "ab", "Min 3 characters"],
    ["Username", "m".repeat(31), "Max 30 characters"],
    ["Username", "μαρία", "Only letters, numbers and underscores"],
    ["Email", "maria@", "Enter a valid email"],
    ["Password", "12345", "Password must be at least 6 characters"],
    ["Confirm password", "not-the-same", "Passwords do not match"],
  ] as const)("%s «%s»: %s", async (label, value, words) => {
    renderForm();
    fill({ [label]: value });
    await tick();
    await create();
    await waitFor(() => expect(field(label)).toBeInvalid());
    expect(field(label).parentElement).toHaveTextContent(words);
    expect(registerWithEmail).not.toHaveBeenCalled();
  });
});

describe("what it hands on", () => {
  it("the new account and the profile still to be written, in the language on screen", async () => {
    renderForm();
    fill();
    await tick();
    await create();
    await waitFor(() => expect(onSignedIn).toHaveBeenCalledTimes(1));
    expect(registerWithEmail).toHaveBeenCalledExactlyOnceWith("maria@example.test", TYPED);
    expect(onSignedIn).toHaveBeenCalledWith({
      kind: "profile",
      uid: "new-user",
      profile: { email: "maria@example.test", username: "maria_p", firstName: "Maria", lastName: "Papa", locale: "en" },
    });
  });

  it("Google: who came back, with nothing typed", async () => {
    renderForm();
    await tick();
    await userEvent.click(google());
    await waitFor(() => expect(onSignedIn).toHaveBeenCalledExactlyOnceWith({ kind: "google", uid: "g-user", email: "maria@gmail.test", displayName: "Maria Papa", locale: "en" }));
    expect(registerWithEmail).not.toHaveBeenCalled();
  });
});

describe("a failure", () => {
  it.each([
    ["auth/email-already-in-use", "An account with this email already exists."],
    ["auth/invalid-email", "Enter a valid email"],
    ["auth/weak-password", "Password should be at least 6 characters."],
    ["auth/network-request-failed", "No internet connection. Try again once you're online."],
    ["auth/internal-error", "Something went wrong. Please try again."],
  ])("%s is said above the form, which can be sent again", async (code, words) => {
    registerWithEmail.mockRejectedValueOnce(failure(code));
    renderForm();
    fill();
    await tick();
    await create();
    expect(await screen.findByRole("alert")).toHaveTextContent(words);
    expect(onSignedIn).not.toHaveBeenCalled();
    expect(field("Email")).toHaveValue("maria@example.test");

    await create();
    await waitFor(() => expect(onSignedIn).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("a profile that could not be written is said too", async () => {
    onSignedIn.mockRejectedValueOnce(new Error("offline"));
    renderForm();
    fill();
    await tick();
    await create();
    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong. Please try again.");
  });

  it("from Google: said, and Google can be pressed again", async () => {
    loginWithGoogle.mockRejectedValueOnce(failure("auth/internal-error"));
    renderForm();
    await tick();
    await userEvent.click(google());
    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong. Please try again.");
    expect(google()).toBeEnabled();
  });

  it("while Google is on its way neither button can be pressed", async () => {
    loginWithGoogle.mockReturnValueOnce(new Promise(() => {}));
    renderForm();
    await tick();
    await userEvent.click(google());
    expect(screen.getByRole("button", { name: "Signing up..." })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Create your account" })).toBeDisabled();
  });
});

describe("where it stands", () => {
  it("on its page: a heading, and a link to sign in", () => {
    renderForm();
    expect(screen.getByRole("heading", { name: "Create your account", level: 1 })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login");
  });

  it("in the dialog: no heading of its own, and signing in switches in place", async () => {
    const onSwitch = vi.fn();
    renderForm({ showHeading: false, onSwitch });
    expect(screen.queryByRole("heading")).toBeNull();
    expect(screen.queryByRole("link", { name: "Sign in" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(onSwitch).toHaveBeenCalledTimes(1);
  });

  it("inside another app's browser Google is off, and says where to open the page", () => {
    browser.inApp = true;
    renderForm();
    expect(google()).toBeDisabled();
    expect(google()).toHaveAttribute("title", "Open in Chrome or Safari to use Google login");
    cleanup();
    browser.inApp = false;
    renderForm();
    expect(google()).toBeEnabled();
    expect(google()).not.toHaveAttribute("title");
  });
});

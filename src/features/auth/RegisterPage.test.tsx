import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../i18n";
import RegisterPage from "./RegisterPage";

// Signing up asks for one thing before anything else: 18 or over, and the
// terms accepted. Neither the form nor Google goes ahead without it.

const auth = vi.hoisted(() => ({
  registerWithEmail: vi.fn(async () => ({ uid: "new-user" })),
  loginWithGoogle: vi.fn(async () => ({ uid: "google-user" })),
}));
vi.mock("../../firebase/auth", () => auth);
const store = vi.hoisted(() => ({ createUser: vi.fn(async () => {}), getUser: vi.fn(async () => null) }));
vi.mock("../../firebase/firestore", () => store);
vi.mock("./googleProfile", () => ({ ensureGoogleProfile: vi.fn(async () => {}) }));

const renderPage = () =>
  render(
    <MemoryRouter>
      <RegisterPage />
    </MemoryRouter>,
  );

const fillForm = async () => {
  await userEvent.type(screen.getByPlaceholderText("e.g. John"), "Maria");
  await userEvent.type(screen.getByPlaceholderText("e.g. Doe"), "Papa");
  await userEvent.type(screen.getByPlaceholderText("e.g. john_doe"), "maria_p");
  await userEvent.type(screen.getByPlaceholderText("you@example.com"), "maria@example.test");
  const [password, confirm] = screen.getAllByPlaceholderText("••••••••");
  await userEvent.type(password, "not-a-real-one");
  await userEvent.type(confirm, "not-a-real-one");
};

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

beforeEach(() => {
  auth.registerWithEmail.mockClear();
  auth.loginWithGoogle.mockClear();
});

describe("signing up", () => {
  it("asks for 18+ and the terms, with links to both pages", () => {
    renderPage();
    const box = screen.getByRole("checkbox", { name: /I am 18 or over and accept the Terms of Use and the Privacy Policy/ });
    expect(box).not.toBeChecked();
    expect(screen.getAllByRole("link", { name: "Terms of Use" })[0]).toHaveAttribute("href", "/terms");
    expect(screen.getAllByRole("link", { name: "Privacy Policy" })[0]).toHaveAttribute("href", "/privacy");
  });

  it("will not create an account from the form until it is ticked", async () => {
    renderPage();
    await fillForm();
    await userEvent.click(screen.getByRole("button", { name: "Create your account" }));
    expect(auth.registerWithEmail).not.toHaveBeenCalled();
    expect(screen.getByRole("checkbox")).toBeInvalid();

    await userEvent.click(screen.getByRole("checkbox"));
    await userEvent.click(screen.getByRole("button", { name: "Create your account" }));
    expect(auth.registerWithEmail).toHaveBeenCalledWith("maria@example.test", "not-a-real-one");
    // The new account's profile, from what was typed — checked for first, so a
    // profile already there is never overwritten.
    await vi.waitFor(() => expect(store.createUser).toHaveBeenCalledWith("new-user", { email: "maria@example.test", username: "maria_p", firstName: "Maria", lastName: "Papa", locale: "en" }));
    expect(store.getUser).toHaveBeenCalledWith("new-user");
    // Six fields typed key by key: slow in a full run, so more than the default 5s.
  }, 20_000);

  it("will not go to Google until it is ticked either", async () => {
    renderPage();
    await userEvent.click(screen.getByRole("button", { name: /Google/ }));
    expect(auth.loginWithGoogle).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("checkbox"));
    await userEvent.click(screen.getByRole("button", { name: /Google/ }));
    expect(auth.loginWithGoogle).toHaveBeenCalledTimes(1);
  });
});

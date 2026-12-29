import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import i18n, * as languages from "../../i18n";
import { AuthLanguagePicker } from "../auth/AuthLanguagePicker";
import { LanguageToggle } from "./LanguageToggle";

const updateUser = vi.hoisted(() => vi.fn(async () => undefined));
const error = vi.hoisted(() => vi.fn());
vi.mock("../../firebase/firestore", () => ({ updateUser }));
vi.mock("../../shared/hooks/useAuth", () => ({ useAuth: () => ({ currentUser: { uid: "u1" } }) }));
vi.mock("react-toastify", () => ({ toast: { error } }));

const show = (what: React.ReactElement) => render(<QueryClientProvider client={new QueryClient()}>{what}</QueryClientProvider>);

beforeEach(async () => {
  vi.restoreAllMocks();
  updateUser.mockClear();
  error.mockClear();
  await i18n.changeLanguage("en");
});

describe("the language, from the top bar and above the sign-in form", () => {
  it("turns the app and is kept on the account", async () => {
    show(<LanguageToggle />);
    await userEvent.click(screen.getByRole("button", { name: "Switch to Greek" }));
    expect(await screen.findByRole("button", { name: "Αλλαγή σε Αγγλικά" })).toBeInTheDocument();
    expect(updateUser).toHaveBeenCalledWith("u1", { locale: "el" });
  });

  it("says so when the words do not come, and changes nothing", async () => {
    vi.spyOn(languages, "switchLanguage").mockResolvedValue(false);
    show(<LanguageToggle />);
    await userEvent.click(screen.getByRole("button", { name: "Switch to Greek" }));
    await waitFor(() => expect(error).toHaveBeenCalledWith("The language could not be downloaded. Try again when you are online."));
    expect(updateUser).not.toHaveBeenCalled();
    expect(i18n.resolvedLanguage).toBe("en");
  });

  it("above the form: the same, in either case", async () => {
    show(<AuthLanguagePicker />);
    await userEvent.click(screen.getByText("Ελληνικά"));
    await waitFor(() => expect(i18n.resolvedLanguage).toBe("el"));
    expect(error).not.toHaveBeenCalled();
    vi.spyOn(languages, "switchLanguage").mockResolvedValue(false);
    await userEvent.click(screen.getByText("English"));
    await waitFor(() => expect(error).toHaveBeenCalledWith("Η γλώσσα δεν κατέβηκε. Δοκίμασε ξανά όταν έχεις σύνδεση."));
    expect(i18n.resolvedLanguage).toBe("el");
  });
});

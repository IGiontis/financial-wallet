import { act, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, expect, it, vi } from "vitest";
import { AuthProvider } from "./AuthContext";
import { useAuth } from "../shared/hooks/useAuth";
import { useWorkspaceSetting } from "../shared/hooks/useWorkspaceSetting";

// Two people on one device. A session that ends by itself (a password changed elsewhere) clears nothing; whoever signs in
// next must find none of the other's banks or plan, and none of it may reach their account.

const fire = vi.hoisted(() => ({ tell: (_user: { uid: string } | null) => {}, saved: vi.fn() }));
vi.mock("../firebase/auth", () => ({
  onAuthStateChange: (tell: typeof fire.tell) => {
    fire.tell = tell;
    return () => {};
  },
}));
vi.mock("../firebase/firestore", () => ({ getUser: async () => ({ workspace: {} }), saveWorkspaceValue: async (...args: unknown[]) => fire.saved(...args) }));

const BANKS = [{ id: "a", name: "Anna's bank" }];
function Banks() {
  const { currentUser } = useAuth();
  const [banks] = useWorkspaceSetting<{ name: string }[]>("money-accounts", []);
  return <p>{currentUser ? `${currentUser.uid}: ${banks.map((b) => b.name).join() || "none"}` : "signed out"}</p>;
}
const open = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AuthProvider>
        <Banks />
      </AuthProvider>
    </QueryClientProvider>,
  );
/** Firebase says who is signed in, and the account's answer has time to come. */
const becomes = (uid: string | null) =>
  act(async () => {
    fire.tell(uid ? { uid } : null);
    await new Promise((done) => setTimeout(done, 30));
  });

beforeEach(() => {
  localStorage.clear();
  fire.saved.mockClear();
});

it("another person finds nothing of the one before, and nothing of theirs is saved to the new account", async () => {
  open();
  await becomes("anna");
  localStorage.setItem("money-accounts", JSON.stringify(BANKS));
  localStorage.setItem("theme-preference", "dark");
  await becomes(null);
  await becomes("babis");
  expect(screen.getByText("babis: none")).toBeInTheDocument();
  expect(fire.saved).not.toHaveBeenCalled();
  expect(localStorage.getItem("money-accounts")).toBeNull();
  // The device's own choices stay.
  expect(localStorage.getItem("theme-preference")).toBe("dark");
});

it("the same person, back after a session that ended by itself, still has what the device held", async () => {
  open();
  await becomes("anna");
  localStorage.setItem("money-accounts", JSON.stringify(BANKS));
  await becomes(null);
  await becomes("anna");
  expect(screen.getByText("anna: Anna's bank")).toBeInTheDocument();
  expect(fire.saved).toHaveBeenCalledWith("anna", "money-accounts", BANKS);
});

it("a device nobody has marked yet keeps what it holds for the first who signs in", async () => {
  localStorage.setItem("money-accounts", JSON.stringify(BANKS));
  open();
  await becomes("anna");
  expect(screen.getByText("anna: Anna's bank")).toBeInTheDocument();
});

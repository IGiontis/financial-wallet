import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { readFileSync } from "node:fs";
import type { ReactNode } from "react";
import i18n from "../../i18n";
import { BasicsTab } from "./BasicsTab";
import { ButtonsTab } from "./ButtonsTab";
import { CardsTab } from "./CardsTab";
import { ChoicesTab } from "./ChoicesTab";
import { EditForm } from "./EditForm";
import { ExpenseForm } from "./ExpenseForm";
import { FieldsTab } from "./FieldsTab";
import { KitFrames } from "./KitFrames";
import { KitPage } from "./KitPage";
import { KitPart } from "./KitPart";
import { KitWindow } from "./KitWindow";
import { ListsTab } from "./ListsTab";
import { RecordView } from "./RecordView";
import { WaitingTab } from "./WaitingTab";
import { WindowsTab } from "./WindowsTab";
import { LOOKS } from "./kitLook";

const read = vi.hoisted(() => vi.fn());
vi.mock("../../firebase/config", () => ({ db: {}, auth: {} }));
vi.mock("../../firebase/firestoreApi", () => new Proxy({}, { has: () => true, get: (_, name) => (name === "then" ? undefined : (...args: unknown[]) => read(name, ...args)) }));

const show = (page: ReactNode, address = "/kit") => {
  const router = createMemoryRouter([{ path: "/kit", element: page }], { initialEntries: [address] });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
};
const dress = () => [document.documentElement.getAttribute("data-nav-style"), document.documentElement.getAttribute("data-bs-theme")];

beforeAll(async () => {
  await i18n.changeLanguage("el");
});
beforeEach(() => {
  localStorage.clear();
  window.matchMedia = vi.fn().mockReturnValue({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined });
  read.mockClear();
});

describe("the kit page", () => {
  it("opens on the first section and goes to another by its tab, kept in the address", () => {
    const router = show(<KitPage />);
    expect(screen.getByRole("region", { name: "Ανύψωση" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Κουμπιά" }));
    expect(screen.getByRole("region", { name: "Διαγραφή" })).toBeInTheDocument();
    expect(router.state.location.search).toBe("?tab=buttons");
  });

  it("wears the look picked, and saves no theme or colourway", () => {
    show(<KitPage />);
    fireEvent.click(screen.getByRole("button", { name: "Μαύρο-χρυσό" }));
    fireEvent.click(screen.getByRole("button", { name: "Σκοτεινό" }));
    expect(dress()).toEqual(["gold", "dark"]);
    expect(Object.keys(localStorage)).toEqual(["kit-tab"]);
  });

  it("shows all eight at once, each a frame of the open section", () => {
    show(<KitPage />, "/kit?tab=cards&width=all");
    const frames = [...document.querySelectorAll("iframe")];
    expect(frames).toHaveLength(8);
    expect(new Set(frames.map((frame) => `${frame.getAttribute("src")} ${frame.width}`)).size).toBe(8);
    for (const frame of frames) expect(frame.getAttribute("src")).toMatch(/^\/kit\?tab=cards&.*frame=1$/);
    expect(screen.queryByRole("region")).toBeNull();
  });

  it("in a frame it is the pieces alone, never frames in a frame", () => {
    show(<KitPage />, "/kit?tab=waiting&colour=gold&theme=dark&width=all&frame=1");
    expect(document.querySelector("iframe")).toBeNull();
    expect(screen.queryByRole("group", { name: "Πλάτος" })).toBeNull();
    expect(dress()).toEqual(["gold", "dark"]);
  });

  it("asks Firestore for nothing, whatever the section", () => {
    show(<KitPage />);
    for (const tab of screen.getAllByRole("tab")) fireEvent.click(tab);
    expect(screen.getByRole("tab", { name: "Αναμονή" })).toHaveAttribute("aria-selected", "true");
    expect(read).not.toHaveBeenCalled();
  });

  it("is in the router only in development", () => {
    const uses = readFileSync("src/lib/router.tsx", "utf8").split("\n").filter((line) => line.includes("features/kit"));
    expect(uses).toHaveLength(1);
    expect(uses[0].trim()).toMatch(/^\.\.\.\(import\.meta\.env\.DEV \? \[/);
    expect(uses[0].trim()).toMatch(/\] : \[\]\),$/);
  });
});

describe("its sections", () => {
  it.each([
    ["BasicsTab", BasicsTab, "Γωνίες"],
    ["ButtonsTab", ButtonsTab, "Κουμπιά ανά σκοπό"],
    ["FieldsTab", FieldsTab, "Ποσό"],
    ["ChoicesTab", ChoicesTab, "Ναι ή όχι"],
    ["CardsTab", CardsTab, "Hero"],
    ["ListsTab", ListsTab, "Διαχείριση"],
    ["WindowsTab", WindowsTab, "Μηνύματα"],
    ["WaitingTab", WaitingTab, "Κάρτα με γραμμές"],
  ])("%s draws its pieces", (_, Section, title) => {
    show(<Section />);
    expect(screen.getByRole("region", { name: title })).toBeInTheDocument();
  });

  it("a part is a named region, and a frame carries its look and its real width", () => {
    show(
      <>
        <KitPart title="Κάτι" note="Μια λέξη" wide>
          μέσα
        </KitPart>
        <KitFrames tab="lists" looks={[LOOKS[0]]} widths={["desktop"]} scale={0.5} />
      </>,
    );
    expect(within(screen.getByRole("region", { name: "Κάτι" })).getByText("μέσα")).toBeInTheDocument();
    const frame = screen.getByTitle("Μπλε · φωτεινό · υπολογιστής 1366");
    expect(frame).toHaveAttribute("width", "1366");
    expect(frame.parentElement).toHaveStyle({ width: "683px" });
  });
});

describe("its windows", () => {
  it("are drawn in the page, and open as the real thing", async () => {
    show(<KitWindow title="Δείγμα">{(close) => <button onClick={close}>κλείσε</button>}</KitWindow>);
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Άνοιξέ το" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "κλείσε" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("the form refuses a missing amount and says so, then checks and saves", () => {
    const close = vi.fn();
    show(<ExpenseForm onClose={close} />);
    fireEvent.click(screen.getByRole("button", { name: "Επόμενο" }));
    fireEvent.click(screen.getByRole("button", { name: "Επόμενο" }));
    expect(screen.getByRole("textbox")).toHaveClass("is-invalid");
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "12,5" } });
    fireEvent.click(screen.getByRole("button", { name: "Επόμενο" }));
    // 1.486,99 + 12,50
    expect(screen.getByText(/1\.499,49/)).toBeInTheDocument();
    expect(close).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Αποθήκευση" }));
    expect(close).toHaveBeenCalledOnce();
  });

  it("an edit saves only a change", () => {
    show(<EditForm onClose={() => undefined} />);
    const save = screen.getByRole("button", { name: "Αποθήκευση" });
    expect(save).toBeDisabled();
    expect(screen.getByRole("status")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Ρεύμα εξοχικού" } });
    expect(save).toBeEnabled();
  });

  it("a record has its two main buttons at the foot and delete last in the list", () => {
    show(<RecordView onClose={() => undefined} />);
    const rows = within(screen.getByRole("group", { name: "Ενέργειες" })).getAllByRole("button");
    expect(rows[rows.length - 1]).toHaveTextContent("Διαγραφή");
    expect(screen.getByRole("button", { name: "Πληρώθηκε" })).toHaveClass("btn-primary");
  });
});

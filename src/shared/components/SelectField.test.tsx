import { useState } from "react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect, beforeAll, afterEach, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { FormFeedback, Label, Modal, ModalBody } from "reactstrap";
import i18n from "../../i18n";
import { SelectField, type SelectOption } from "./SelectField";

// Finds by the shared search (accents and Greeklish never matter), picks with a click or the keyboard, and says so when
// nothing matches.

const CARDS: SelectOption[] = [
  { value: "alpha", label: "Alpha Bank", hint: "5.992,86 €", group: "Κάρτες" },
  { value: "viva", label: "Viva Wallet", hint: "414,25 €", group: "Κάρτες" },
  { value: "piraeus", label: "Πειραιώς Ταμιευτήριο", hint: "6.390,00 €", group: "Κάρτες" },
  { value: "cash", label: "Πορτοφόλι", group: "Μετρητά" },
];

beforeAll(async () => {
  window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});

describe("SelectField", () => {
  it("shows the chosen option and opens its list grouped", async () => {
    const user = userEvent.setup();
    render(<SelectField label="Card" options={CARDS} value="viva" onChange={() => {}} />);
    const field = screen.getByRole("combobox", { name: "Card" });
    expect(field).toHaveTextContent("Viva Wallet");
    await user.click(field);
    const list = screen.getByRole("listbox");
    expect(within(list).getByRole("group", { name: "Μετρητά" })).toBeInTheDocument();
    expect(within(list).getByRole("option", { name: /Viva Wallet/ })).toHaveAttribute("aria-selected", "true");
  });

  describe("a filter's ✕", () => {
    const FILTER = [{ value: "", label: "All cards" }, ...CARDS];
    function Filter({ start = "viva", shut = false }: { start?: string; shut?: boolean }) {
      const [card, setCard] = useState(start);
      return <SelectField label="Card" options={FILTER} value={card} onChange={setCard} clearsTo="" disabled={shut} />;
    }
    const field = () => screen.getByRole("combobox", { name: "Card" });

    it("takes the choice off without opening the list, and goes with it", async () => {
      render(<Filter />);
      await userEvent.click(within(field()).getByTitle("Clear"));
      expect(field()).toHaveTextContent("All cards");
      expect(screen.queryByRole("listbox")).toBeNull();
      expect(screen.queryByTitle("Clear")).toBeNull();
      // And from there it opens as any other.
      await userEvent.click(field());
      expect(screen.getByRole("listbox")).toBeInTheDocument();
    });

    it("Delete on the field does the same", () => {
      render(<Filter />);
      fireEvent.keyDown(field(), { key: "Delete" });
      expect(field()).toHaveTextContent("All cards");
    });

    it("is there only for a choice to take off, on a field that has an «all» and is not shut", () => {
      const { unmount } = render(<Filter start="" />);
      expect(screen.queryByTitle("Clear")).toBeNull();
      unmount();
      const shut = render(<Filter shut />);
      expect(screen.queryByTitle("Clear")).toBeNull();
      shut.unmount();
      render(<SelectField label="Card" options={CARDS} value="viva" onChange={() => {}} />);
      expect(screen.queryByTitle("Clear")).toBeNull();
    });
  });

  it("every filter with an «all» can be cleared", () => {
    const dir = join(__dirname, "..", "..", "features", "transactions");
    const files = ["components/CategorySelect.tsx", "pages/LedgerPage.tsx"].map((file) => readFileSync(join(dir, file), "utf8"));
    const count = (text: string, what: RegExp) => (text.match(what) ?? []).length;
    expect(files.map((text) => count(text, /clearsTo=/g))).toEqual(files.map((text) => count(text, /<SelectField/g)));
  });

  it("picks with a click and closes", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<SelectField label="Card" options={CARDS} value="viva" onChange={onChange} />);
    await user.click(screen.getByRole("combobox", { name: "Card" }));
    await user.click(screen.getByRole("option", { name: /Πορτοφόλι/ }));
    expect(onChange).toHaveBeenCalledWith("cash");
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("finds without accents and in Greeklish, and says when nothing matches", async () => {
    const user = userEvent.setup();
    render(<SelectField label="Card" options={CARDS} value="alpha" onChange={() => {}} searchable />);
    await user.click(screen.getByRole("combobox", { name: "Card" }));
    const search = screen.getByRole("searchbox");
    await user.type(search, "peiraios");
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([expect.stringContaining("Πειραιώς")]);
    await user.clear(search);
    await user.type(search, "zzz");
    expect(screen.queryAllByRole("option")).toHaveLength(0);
    expect(screen.getByText(i18n.t("common.noMatches"))).toBeInTheDocument();
  });

  it("moves with the arrows, picks with Enter, closes with Escape", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<SelectField label="Card" options={CARDS} value="alpha" onChange={onChange} />);
    await user.click(screen.getByRole("combobox", { name: "Card" }));
    await user.keyboard("{ArrowDown}{Enter}");
    expect(onChange).toHaveBeenCalledWith("viva");
    await user.click(screen.getByRole("combobox", { name: "Card" }));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).toBeNull();
  });
});

const field = (name: string | RegExp = "Card") => screen.getByRole("combobox", { name });
const option = (name: string | RegExp) => screen.getByRole("option", { name });
const DAYS: SelectOption<number>[] = ["Sunday", "Monday", "Tuesday"].map((label, value) => ({ value, label }));

describe("SelectField: what it stores", () => {
  it("keeps a number a number, 0 included, and never takes the text for it", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { rerender } = render(<SelectField label="Day" options={DAYS} value={2} onChange={onChange} />);
    await user.click(field("Day"));
    await user.click(option("Sunday"));
    expect(onChange).toHaveBeenCalledExactlyOnceWith(0);
    rerender(<SelectField label="Day" options={DAYS} value={0} onChange={onChange} />);
    expect(field("Day")).toHaveTextContent("Sunday");
  });

  it("tells nobody when the choice already made is picked again", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<SelectField label="Card" options={CARDS} value="viva" onChange={onChange} />);
    await user.click(field());
    await user.click(option(/Viva/));
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("shows the placeholder for a value no choice has, and an empty choice by its own words", () => {
    const { rerender } = render(<SelectField label="Card" options={CARDS} value="gone" onChange={() => {}} placeholder="Pick a card" />);
    expect(field()).toHaveTextContent("Pick a card");
    rerender(<SelectField label="Card" options={[{ value: "", label: "No card" }, ...CARDS]} value="" onChange={() => {}} placeholder="Pick a card" />);
    expect(field()).toHaveTextContent("No card");
  });

  it("skips a choice that cannot be picked", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<SelectField label="Card" options={CARDS.map((c) => ({ ...c, disabled: c.value === "viva" }))} value="alpha" onChange={onChange} />);
    await user.click(field());
    await user.click(option(/Viva/));
    expect(onChange).not.toHaveBeenCalled();
    await user.keyboard("{ArrowDown}{Enter}");
    expect(onChange).toHaveBeenCalledExactlyOnceWith("piraeus");
  });
});

describe("SelectField: its label and its message", () => {
  it("is named by its <Label for>, and a click on the label opens and closes it", async () => {
    const user = userEvent.setup();
    render(
      <>
        <Label for="card">Which card</Label>
        <SelectField id="card" label="Which card" options={CARDS} value="viva" onChange={() => {}} invalid required />
        <FormFeedback>Pick one</FormFeedback>
      </>,
    );
    expect(field("Which card")).toHaveTextContent("Viva Wallet");
    expect(field("Which card")).toHaveAttribute("aria-required", "true");
    // Bootstrap shows the feedback that follows an `is-invalid` field.
    expect(field("Which card")).toHaveClass("is-invalid");
    await user.click(screen.getByText("Which card"));
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    await user.click(screen.getByText("Which card", { selector: "label" }));
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("is left only when focus leaves it: not while its list is open", async () => {
    const user = userEvent.setup();
    const onBlur = vi.fn();
    render(
      <>
        <SelectField label="Card" options={CARDS} value="viva" onChange={() => {}} onBlur={onBlur} />
        <button type="button">After</button>
      </>,
    );
    await user.click(field());
    await user.click(option(/Alpha/));
    expect(field()).toHaveFocus();
    expect(onBlur).not.toHaveBeenCalled();
    await user.click(field());
    await user.click(screen.getByRole("button", { name: "After" }));
    expect(onBlur).toHaveBeenCalledTimes(1);
  });
});

/** Escape as a browser sends it: down, then up on whatever has the focus by then. Reactstrap reads `keyCode`. */
function pressEscape() {
  fireEvent.keyDown(document.activeElement!, { key: "Escape", keyCode: 27 });
  fireEvent.keyUp(document.activeElement!, { key: "Escape", keyCode: 27 });
}

/** A dialog that closes on Escape and on its form's submit, as the app's do. */
function InDialog({ onClose, onSubmit = () => {}, onKeyDown }: { onClose: () => void; onSubmit?: () => void; onKeyDown?: () => void }) {
  const [card, setCard] = useState("alpha");
  return (
    <Modal isOpen toggle={onClose} backdrop="static" fade={false}>
      <ModalBody>
        <form
          onKeyDown={onKeyDown}
          onSubmit={(e) => {
            e.preventDefault();
            onSubmit();
          }}
        >
          <SelectField label="Card" options={CARDS} value={card} onChange={setCard} searchable />
          <input aria-label="Amount" />
          <button type="submit">Save</button>
        </form>
      </ModalBody>
    </Modal>
  );
}

describe("two SelectFields", () => {
  it("never have their lists open together", async () => {
    render(
      <>
        <SelectField label="Card" options={CARDS} value="viva" onChange={() => {}} />
        <SelectField label="Day" options={DAYS} value={1} onChange={() => {}} />
      </>,
    );
    // A bare click, with no pointer before it — what assistive technology may send.
    fireEvent.click(field());
    fireEvent.click(field("Day"));
    await waitFor(() => expect(screen.getAllByRole("listbox")).toHaveLength(1));
    expect(option("Monday")).toHaveFocus();
  });
});

describe("SelectField inside a dialog", () => {
  it("Escape closes the list and leaves the dialog; the next Escape is the dialog's", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<InDialog onClose={onClose} />);
    await user.click(field());
    pressEscape();
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    expect(field()).toHaveFocus();
    pressEscape();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("a pick, by click or by Enter, never submits the form or reaches its keys", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    const onKeyDown = vi.fn();
    render(<InDialog onClose={() => {}} onSubmit={onSubmit} onKeyDown={onKeyDown} />);
    await user.click(field());
    // Inside the `aria-modal` dialog, or a screen reader could not reach it.
    expect(screen.getByRole("dialog")).toContainElement(screen.getByRole("listbox"));
    await user.click(option(/Viva/));
    expect(field()).toHaveFocus();
    await user.click(field());
    await user.keyboard("{ArrowDown}{Enter}");
    expect(field()).toHaveTextContent("Πειραιώς");
    expect(field()).toHaveFocus();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(onKeyDown).not.toHaveBeenCalled();
  });

  it("Tab closes the list and goes on from the field", async () => {
    const user = userEvent.setup();
    render(<InDialog onClose={() => {}} />);
    await user.click(field());
    // Not prevented: the browser moves on from where the focus is by then — the field.
    expect(fireEvent.keyDown(document.activeElement!, { key: "Tab", keyCode: 9 })).toBe(true);
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(field()).toHaveFocus();
  });
});

describe("SelectField: where the list opens", () => {
  afterEach(() => vi.restoreAllMocks());

  /** A 1000 × 600 screen, a list 300 tall and 260 wide, the field where the test puts it. */
  function screenWith(box: () => { top: number; left: number; width: number }) {
    vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(1000);
    vi.spyOn(document.documentElement, "clientHeight", "get").mockReturnValue(600);
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(300);
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(260);
    vi.spyOn(HTMLButtonElement.prototype, "getBoundingClientRect").mockImplementation(() => {
      const { top, left, width } = box();
      return new DOMRect(left, top, width, 40);
    });
  }
  const panel = () => screen.getByRole("listbox").parentElement!;

  it("under the field, or over it when there is no room below, and never past the right edge", async () => {
    const user = userEvent.setup();
    let top = 100;
    screenWith(() => ({ top, left: 900, width: 80 }));
    render(<SelectField label="Card" options={CARDS} value="viva" onChange={() => {}} />);
    await user.click(field());
    // 260 wide, 8 from the edge of a 1000 screen.
    expect(panel()).toHaveStyle({ top: "146px", left: "732px" });
    await user.keyboard("{Escape}");
    top = 500;
    await user.click(field());
    expect(panel()).toHaveStyle({ bottom: "106px" });
    expect(panel().style.top).toBe("");
  });

  it("follows the field while the dialog scrolls, and closes when the field scrolls out of it", async () => {
    const user = userEvent.setup();
    let top = 200;
    screenWith(() => ({ top, left: 100, width: 300 }));
    render(
      <div data-testid="body">
        <SelectField label="Card" options={CARDS} value="viva" onChange={() => {}} />
      </div>,
    );
    const body = screen.getByTestId("body");
    vi.spyOn(body, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 100, 1000, 400));
    await user.click(field());
    top = 150;
    fireEvent.scroll(body);
    await waitFor(() => expect(panel()).toHaveStyle({ top: "196px" }));
    // Its own scrolling is not the dialog's.
    fireEvent.scroll(screen.getByRole("listbox"));
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    top = 20;
    fireEvent.scroll(body);
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(field()).toHaveFocus();
  });
});

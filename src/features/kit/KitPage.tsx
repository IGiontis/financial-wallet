import type { ComponentType } from "react";
import { useSearchParams } from "react-router-dom";
import { Container } from "reactstrap";
import type { IconType } from "react-icons";
import { FiCheckSquare, FiCreditCard, FiDroplet, FiEdit3, FiList, FiLoader, FiMaximize2, FiMousePointer } from "react-icons/fi";
import { ChoiceSlides } from "../../shared/components/ChoiceSlides";
import { PageHeader } from "../../shared/components/PageHeader";
import { PageShell } from "../../shared/components/PageShell";
import { PageTabs } from "../../shared/components/PageTabs";
import { ViewSwitch } from "../../shared/components/ViewSwitch";
import columns from "../../shared/css/WideColumns.module.css";
import { usePageTab } from "../../shared/hooks/usePageTab";
import { useTheme } from "../../shared/hooks/useTheme";
import { pageTabIds } from "../../shared/utils/pageTabIds";
import { BasicsTab } from "./BasicsTab";
import { ButtonsTab } from "./ButtonsTab";
import { CardsTab } from "./CardsTab";
import { ChoicesTab } from "./ChoicesTab";
import { FieldsTab } from "./FieldsTab";
import { KitFrames } from "./KitFrames";
import { ListsTab } from "./ListsTab";
import { WaitingTab } from "./WaitingTab";
import { WindowsTab } from "./WindowsTab";
import { lookOf, LOOKS, useWornLook } from "./kitLook";

const PANELS = {
  basics: BasicsTab,
  buttons: ButtonsTab,
  fields: FieldsTab,
  choices: ChoicesTab,
  cards: CardsTab,
  lists: ListsTab,
  windows: WindowsTab,
  waiting: WaitingTab,
} satisfies Record<string, ComponentType>;
type Tab = keyof typeof PANELS;

const TABS: readonly { id: Tab; label: string; icon: IconType }[] = [
  { id: "basics", label: "Βάση", icon: FiDroplet },
  { id: "buttons", label: "Κουμπιά", icon: FiMousePointer },
  { id: "fields", label: "Πεδία", icon: FiEdit3 },
  { id: "choices", label: "Επιλογές", icon: FiCheckSquare },
  { id: "cards", label: "Κάρτες", icon: FiCreditCard },
  { id: "lists", label: "Λίστες", icon: FiList },
  { id: "windows", label: "Παράθυρα", icon: FiMaximize2 },
  { id: "waiting", label: "Αναμονή", icon: FiLoader },
];
const TAB_IDS = TABS.map((tab) => tab.id);

const SHOWN = [
  { id: "here", label: "Αυτή η οθόνη" },
  { id: "phone", label: "Κινητό" },
  { id: "desktop", label: "Υπολογιστής" },
  { id: "all", label: "Και οι 8" },
] as const;
type Shown = (typeof SHOWN)[number]["id"];

/**
 * Every shared piece, the real one, with invented figures: in this screen's own width, in a frame as wide as a phone or a
 * computer, or in all eight looks at once. Development only (`router.tsx`). Look, width and tab are in the address.
 */
export function KitPage() {
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = usePageTab<Tab>(TAB_IDS, "basics", "kit-tab");
  const reader = useTheme();
  const own = { colour: reader.navStyle, theme: reader.theme };
  const look = lookOf(params, own);
  useWornLook(look, own);

  const inFrame = params.has("frame");
  const shown: Shown = inFrame ? "here" : (SHOWN.find(({ id }) => id === params.get("width"))?.id ?? "here");
  const put = (name: string, value: string) =>
    setParams(
      (before) => {
        const next = new URLSearchParams(before);
        next.set(name, value);
        return next;
      },
      { replace: true },
    );

  const Panel = PANELS[tab];
  const ids = pageTabIds("kit", tab);

  return (
    <Container fluid className="py-2">
      <PageShell>
        <PageHeader title="Κιτ" subtitle="Κάθε κοινό κομμάτι της εφαρμογής, με ψεύτικα ποσά. Μόνο στο dev.">
          <PageTabs base="kit" label="Κομμάτια του κιτ" tabs={TABS} value={tab} onChange={setTab} />
        </PageHeader>

        {!inFrame && (
          <div className="d-flex flex-wrap gap-2 mb-3">
            <ViewSwitch label="Χρώματα" value={look.colour} onChange={(colour) => put("colour", colour)} options={[{ id: "blue", label: "Μπλε" }, { id: "gold", label: "Μαύρο-χρυσό" }]} />
            <ViewSwitch label="Θέμα" value={look.theme} onChange={(theme) => put("theme", theme)} options={[{ id: "light", label: "Φωτεινό" }, { id: "dark", label: "Σκοτεινό" }]} />
            <ViewSwitch label="Πλάτος" value={shown} onChange={(width) => put("width", width)} options={SHOWN} />
          </div>
        )}

        <div role="tabpanel" id={ids.panel} aria-labelledby={ids.tab}>
          {shown === "here" && (
            <div className={columns.columns} style={{ "--column-min": "28rem", "--column-gap": "var(--space-4)" } as React.CSSProperties}>
              <Panel />
            </div>
          )}
          {shown === "all" && <KitFrames tab={tab} looks={LOOKS} widths={["phone", "desktop"]} scale={0.5} />}
          {(shown === "phone" || shown === "desktop") && <KitFrames tab={tab} looks={[look]} widths={[shown]} />}
        </div>
      </PageShell>
      {/* Mounted by the app's layout everywhere else: the chosen mark of every choice slides. */}
      <ChoiceSlides />
    </Container>
  );
}

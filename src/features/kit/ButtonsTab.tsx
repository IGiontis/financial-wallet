import { FiBell, FiCalendar, FiChevronLeft, FiChevronRight, FiEdit2 } from "react-icons/fi";
import { toast } from "react-toastify";
import { ActionButton, AddButton, DeleteButton, type ButtonIntent } from "../../shared/buttons";
import { AddRound } from "../../shared/components/PageTabs";
import { ZoomButton } from "../../shared/components/ChartZoom";
import { toastDeleted } from "../../shared/feedback/toastDeleted";
import { PAGE_GROUPS, PAGE_ICONS } from "../../shared/utils/pageIcons";
import { KitPart } from "./KitPart";

/** Every intent there is, each with words it is used for. */
const WORDS: Record<ButtonIntent, string> = {
  save: "Αποθήκευση",
  next: "Επόμενο",
  confirm: "Πληρώθηκε",
  add: "Προσθήκη",
  accent: "Δες όλες",
  cancel: "Ακύρωση",
  back: "Πίσω",
  edit: "Επεξεργασία",
  secondary: "Αντιγραφή",
  spend: "Έξοδο",
  quiet: "Ιστορικό",
  danger: "Αφαίρεση",
  destroy: "Ναι, διαγραφή",
  warning: "Παύση",
  caution: "Συνέχεια έτσι",
  plain: "Σελίδα 2",
  link: "Τι είναι αυτό;",
};
const INTENTS = Object.keys(WORDS) as ButtonIntent[];
/** The ones drawn with an edge: the only ones `dashed` changes. */
const OUTLINED: readonly ButtonIntent[] = ["accent", "cancel", "spend", "danger", "warning"];

const row = "d-flex flex-wrap align-items-center gap-2";
const said = () => void toast.info("Πάτησες ένα κουμπί του κιτ");
const gone = (name: string) => void toastDeleted(`Το «${name}» διαγράφηκε`);

/** Every button, by what it does, in every state. */
export function ButtonsTab() {
  return (
    <>
      <KitPart title="Κουμπιά ανά σκοπό" note="Κάτω από το καθένα το intent του.">
        <div className="d-flex flex-wrap gap-3">
          {INTENTS.map((intent) => (
            <div key={intent} className="text-center">
              <ActionButton intent={intent} onClick={said}>
                {WORDS[intent]}
              </ActionButton>
              <div className="small text-body-secondary mt-1">{intent}</div>
            </div>
          ))}
        </div>
      </KitPart>
      <KitPart title="Δουλεύουν (busy)">
        <div className={row}>
          {INTENTS.map((intent) => (
            <ActionButton key={intent} intent={intent} busy>
              {WORDS[intent]}
            </ActionButton>
          ))}
        </div>
      </KitPart>
      <KitPart title="Κλειστά (disabled)">
        <div className={row}>
          {INTENTS.map((intent) => (
            <ActionButton key={intent} intent={intent} disabled>
              {WORDS[intent]}
            </ActionButton>
          ))}
        </div>
      </KitPart>
      <KitPart title="Διακεκομμένα (dashed)">
        <div className={row}>
          {OUTLINED.map((intent) => (
            <ActionButton key={intent} intent={intent} dashed onClick={said}>
              {WORDS[intent]}
            </ActionButton>
          ))}
        </div>
      </KitPart>
      <KitPart title="Μεγέθη">
        {(["sm", "md", "lg"] as const).map((size) => (
          <div key={size} className={`${row} mb-2`}>
            <ActionButton intent="save" size={size} onClick={said}>
              Αποθήκευση
            </ActionButton>
            <ActionButton intent="back" size={size} onClick={said}>
              <FiChevronLeft aria-hidden /> Πίσω
            </ActionButton>
            <ActionButton intent="edit" size={size} iconOnly aria-label="Επεξεργασία" onClick={said}>
              <FiEdit2 aria-hidden />
            </ActionButton>
            <ActionButton intent="plain" size={size} iconOnly aria-label="Επόμενη σελίδα" onClick={said}>
              <FiChevronRight aria-hidden />
            </ActionButton>
          </div>
        ))}
      </KitPart>
      <KitPart title="Διαγραφή" note="Ρωτάει πρώτα. Σκέτος κάδος μόνο σε γραμμή πυκνής λίστας.">
        <div className={row}>
          <DeleteButton what="Ρεύμα" onClick={() => gone("Ρεύμα")} />
          <DeleteButton size="sm" what="Νερό" onClick={() => gone("Νερό")} />
          <DeleteButton size="sm" iconOnly what="Ίντερνετ" onClick={() => gone("Ίντερνετ")} />
          <DeleteButton busy opensConfirm onClick={said} />
          <DeleteButton disabled title="Χωρίς σύνδεση δεν σβήνεται" onClick={said} />
        </div>
      </KitPart>
      <KitPart title="Το «+»" note="Τετράγωνο με το χρώμα της ομάδας, στρογγυλό δίπλα στις καρτέλες.">
        <div className={row}>
          <AddButton label="Νέα συναλλαγή" onClick={said} />
          <AddButton label="Νέα συναλλαγή, μικρό" small onClick={said} />
          {(["/transactions", "/goals", "/debts"] as const).map((page) => (
            <AddButton key={page} label={`Νέο από ${page}`} icon={PAGE_ICONS[page]} group={PAGE_GROUPS[page]} onClick={said} />
          ))}
          <AddButton label="Νέα συναλλαγή, κλειστό" disabled onClick={said} />
          <AddRound label="Νέος στόχος" onClick={said} />
          <ZoomButton onClick={said} />
        </div>
      </KitPart>
      <KitPart title="Με εικονίδιο και λέξη">
        <div className={row}>
          <ActionButton intent="add" onClick={said}>
            <FiBell aria-hidden /> Υπενθύμιση
          </ActionButton>
          <ActionButton intent="secondary" onClick={said}>
            <FiCalendar aria-hidden /> Αλλαγή μέρας
          </ActionButton>
        </div>
      </KitPart>
    </>
  );
}

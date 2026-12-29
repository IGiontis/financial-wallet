import { useState } from "react";
import { FiCopy, FiEdit2, FiTrash2 } from "react-icons/fi";
import { toast } from "react-toastify";
import { useTranslation } from "react-i18next";
import { InfoLegend } from "../../shared/components/InfoLegend";
import { ManageList } from "../../shared/components/ManageList";
import { MoneyTree } from "../../shared/components/MoneyTree";
import { MENU_DIVIDER, RowMenu } from "../../shared/components/RowMenu";
import { Stacks } from "../../shared/components/Stacks";
import { ViewSwitch } from "../../shared/components/ViewSwitch";
import { toastDeleted } from "../../shared/feedback/toastDeleted";
import { useCurrencyConverter } from "../../shared/hooks/useCurrencyConverter";
import { RowsShift } from "../../shared/motion/RowsShift";
import { toneChip } from "../../shared/utils/tone";
import { signedMoney } from "../calendar/signedMoney";
import { KitPart } from "./KitPart";

const ROWS = [
  { id: "power", icon: "⚡", name: "Ρεύμα", meta: "Λογαριασμοί · Κάρτα μισθοδοσίας", amount: -81.7 },
  { id: "salary", icon: "💼", name: "Μισθός", meta: "Εργασία · Κάρτα μισθοδοσίας", amount: 1250 },
  { id: "market", icon: "🛒", name: "Σούπερ μάρκετ της γειτονιάς", meta: "Σούπερ μάρκετ · Πορτοφόλι", amount: -42.18 },
];

const TODAY = new Date(2026, 11, 26);

const sumOf = (rows: { left: number }[]) => rows.reduce((sum, row) => sum + row.left, 0);

/** Rows, their menus and the lists that hold them. */
export function ListsTab() {
  const { format } = useCurrencyConverter();
  const { i18n } = useTranslation();
  const [order, setOrder] = useState<"new" | "amount">("new");
  const [active, setActive] = useState(true);
  const rows = order === "new" ? ROWS : [...ROWS].sort((a, b) => b.amount - a.amount);
  const said = (what: string) => () => toast.info(what);

  return (
    <>
      <KitPart title="Επίπεδη λίστα με μενού γραμμής" note="Με άλλη σειρά οι γραμμές γλιστρούν στη θέση τους.">
        <ViewSwitch className="mb-2" label="Σειρά" value={order} onChange={setOrder} options={[{ id: "new", label: "Πιο νέα" }, { id: "amount", label: "Ποσό" }]} />
        <RowsShift by={order}>
          {rows.map((row) => (
            <div key={row.id} data-row={row.id} className="d-flex align-items-center gap-2 border-bottom">
              <button type="button" className="hover-row btn d-flex align-items-center gap-2 flex-grow-1 text-start px-1" style={{ minWidth: 0 }} onClick={said(row.name)}>
                <span aria-hidden>{row.icon}</span>
                <span className="flex-grow-1" style={{ minWidth: 0 }}>
                  <span className="d-block text-break">{row.name}</span>
                  <span className="d-block small text-body-secondary">{row.meta}</span>
                </span>
                <strong className="text-nowrap" style={{ color: `var(--${row.amount < 0 ? "expense" : "income"}-text)` }}>
                  {signedMoney(row.amount, format)}
                </strong>
              </button>
              <RowMenu
                label={`Ενέργειες: ${row.name}`}
                entries={[
                  { label: "Επεξεργασία", icon: <FiEdit2 aria-hidden />, onSelect: said("Επεξεργασία") },
                  { label: "Αντιγραφή", icon: <FiCopy aria-hidden />, onSelect: said("Αντιγραφή"), disabled: row.id === "salary" },
                  MENU_DIVIDER,
                  { label: "Διαγραφή", icon: <FiTrash2 aria-hidden />, danger: true, onSelect: () => toastDeleted(`Το «${row.name}» διαγράφηκε`) },
                ]}
              />
            </div>
          ))}
        </RowsShift>
      </KitPart>
      <KitPart title="Κάρτα που πατιέται" note="Πέρασε από πάνω, ή πήγαινε με Tab.">
        <button type="button" className="card hover-card w-100 text-start" onClick={said("Στόχος: διακοπές")}>
          <span className="card-body d-flex justify-content-between gap-2">
            <span>Στόχος: διακοπές</span>
            <strong className="text-nowrap">{format(620)}</strong>
          </span>
        </button>
      </KitPart>
      <KitPart title="Διαχείριση">
        <ManageList
          onEdit={said("Επεξεργασία")}
          onDelete={() => toastDeleted("Διαγράφηκε")}
          onToggle={(_, on) => setActive(on)}
          groups={[
            { key: "monthly", title: "Κάθε μήνα", tone: "primary", items: [{ id: "net", name: "Ίντερνετ", icon: "🌐", meta: "κάθε μήνα στις 12", tag: "Σταθερό", active }] },
            { key: "off", title: "Σταματημένα", items: [{ id: "gym", name: "Γυμναστήριο", icon: "🏋️", meta: "κάθε μήνα στις 5", offTag: "Σε παύση" }] },
          ]}
        />
      </KitPart>
      <KitPart title="Ομάδες που ανοίγουν και κλείνουν" note="Όσες έχουν χρονιά μπαίνουν κάτω από τον τίτλο της. Η συσκευή θυμάται ποιες έκλεισες.">
        <Stacks
          groups={[
            { id: "late", label: "Καθυστερημένα", urgent: true, rows: [{ name: "Σέρβις ποδηλάτου", left: 35 }] },
            { id: "2027-03", label: "Μάρτιος", year: 2027, rows: [{ name: "Ταξίδι", left: 480 }, { name: "Ασφάλεια", left: 120 }] },
            { id: "2027-06", label: "Ιούνιος", year: 2027, rows: [{ name: "Διακοπές", left: 620 }] },
          ]}
          storageKey="kit:stack"
          count={(group) => group.rows.length}
          totals={(group) => `μένουν ${format(sumOf(group.rows))}`}
          yearTotals={(months) => `μένουν ${format(sumOf(months.flatMap((month) => month.rows)))}`}
          yearAs="h3"
        >
          {(group) => group.rows.map((row) => <div key={row.name} className="px-3 py-2 border-top">{row.name}</div>)}
        </Stacks>
      </KitPart>
      <KitPart title="Τι σημαίνουν τα χρώματα">
        <span className="small me-2">Πίσω από το ⓘ:</span>
        <InfoLegend
          title="Τι σημαίνουν τα χρώματα"
          entries={[
            { id: "in", swatch: <span className="badge" style={toneChip("income")}>+</span>, text: "Μπήκαν λεφτά" },
            { id: "out", swatch: <span className="badge" style={toneChip("expense")}>−</span>, text: "Βγήκαν λεφτά" },
          ]}
        >
          Τα χρώματα είναι ίδια σε κάθε σελίδα.
        </InfoLegend>
      </KitPart>
      <KitPart title="Δέντρο ημερών" wide>
        <MoneyTree
          label="Τέσσερις μέρες"
          today={TODAY}
          locale={i18n.resolvedLanguage ?? "en"}
          formatCurrency={format}
          onOpen={said("Άνοιξε η εγγραφή")}
          days={[
            { date: new Date(2026, 11, 22), leaves: [{ id: "salary", direction: "in", label: "Μισθός", amount: 1250, icon: "💼", done: true, state: { kind: "done", word: "Ήρθε" } }, { id: "water", direction: "out", label: "Νερό", amount: 34.5, icon: "🚰", late: true, state: { kind: "late", word: "Άργησε", extra: "4 μέρες" } }] },
            { date: TODAY, leaves: [{ id: "net", direction: "out", label: "Ίντερνετ", amount: 32.9, icon: "🌐", state: { kind: "due", word: "Σήμερα" } }] },
            { date: new Date(2026, 11, 29), leaves: [{ id: "rent", direction: "out", label: "Ενοίκιο γκαρσονιέρας", amount: 420, icon: "🏠", upcoming: true, state: { kind: "coming", word: "Έρχεται", extra: "σε 3 μέρες" } }] },
            { date: new Date(2027, 0, 1), leaves: [{ id: "gym", direction: "out", label: "Γυμναστήριο", amount: 30, icon: "🏋️", upcoming: true, approximate: true, state: { kind: "first", word: "Ξεκινάει" } }] },
          ]}
        />
      </KitPart>
    </>
  );
}

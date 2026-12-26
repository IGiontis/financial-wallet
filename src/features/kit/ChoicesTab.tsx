import { useState } from "react";
import { startOfMonth } from "date-fns";
import { FiCalendar, FiFilter, FiList, FiGitBranch } from "react-icons/fi";
import { GoalPickMenu } from "../budget/components/GoalPickMenu";
import { ChoiceTiles } from "../../shared/components/ChoiceTiles";
import { DayPicker } from "../../shared/components/DayPicker";
import { DensitySwitch } from "../../shared/components/DensitySwitch";
import { EveryPicker, type EveryUnit } from "../../shared/components/EveryPicker";
import { MonthNav } from "../../shared/components/MonthNav";
import { MonthPicks, MonthRunGrid } from "../../shared/components/MonthRunGrid";
import { ViewSwitch } from "../../shared/components/ViewSwitch";
import { YesNoChoice } from "../../shared/components/YesNoChoice";
import pills from "../../shared/css/LengthPills.module.css";
import segmented from "../../shared/css/Segmented.module.css";
import { useCurrencyConverter } from "../../shared/hooks/useCurrencyConverter";
import type { Density } from "../../shared/hooks/useDensity";
import { useToday } from "../../shared/hooks/useToday";
import { KitPart } from "./KitPart";

const PERIODS = ["Μήνας", "Έτος", "Όλα"];
const LENGTHS = ["3 μήνες", "6 μήνες", "1 χρόνος"];
const UNIT: Record<EveryUnit, [one: string, many: string]> = { weekly: ["εβδομάδα", "εβδομάδες"], monthly: ["μήνα", "μήνες"], yearly: ["χρόνο", "χρόνια"] };

/** Every way of picking one, or several, of a few. */
export function ChoicesTab() {
  const today = useToday();
  const { format } = useCurrencyConverter();
  const [period, setPeriod] = useState(PERIODS[0]);
  const [side, setSide] = useState<"owe" | "lend">("owe");
  const [view, setView] = useState<"list" | "calendar" | "tree">("list");
  const [density, setDensity] = useState<Density>("normal");
  const [length, setLength] = useState(LENGTHS[1]);
  const [status, setStatus] = useState("all");
  const [money, setMoney] = useState("spent");
  const [paid, setPaid] = useState<readonly string[]>(["nikos"]);
  const [kind, setKind] = useState("bank");
  const [yes, setYes] = useState<boolean | undefined>(true);
  const [day, setDay] = useState("12");
  const [every, setEvery] = useState<{ unit: EveryUnit; count: number }>({ unit: "monthly", count: 2 });
  const [months, setMonths] = useState([0, 6]);
  const [run, setRun] = useState([2, 5]);
  const [month, setMonth] = useState(startOfMonth(today));

  return (
    <>
      <KitPart title="Μία από λίγες">
        <div className="d-flex flex-column gap-3 align-items-start">
          <div className={segmented.group} role="group" aria-label="Περίοδος">
            {PERIODS.map((name) => (
              <button key={name} type="button" aria-pressed={period === name} className={`${segmented.item} ${period === name ? segmented.active : ""}`} onClick={() => setPeriod(name)}>
                {name}
              </button>
            ))}
          </div>
          <div className={`${segmented.group} ${segmented.even} w-100`} role="group" aria-label="Ποιος χρωστάει">
            <button type="button" aria-pressed={side === "owe"} className={`${segmented.item} ${segmented.owe} ${side === "owe" ? segmented.active : ""}`} onClick={() => setSide("owe")}>
              Χρωστάω
            </button>
            <button type="button" aria-pressed={side === "lend"} className={`${segmented.item} ${segmented.lend} ${side === "lend" ? segmented.active : ""}`} onClick={() => setSide("lend")}>
              Μου χρωστάνε
            </button>
          </div>
          <ViewSwitch
            label="Προβολή"
            value={view}
            onChange={setView}
            options={[
              { id: "list", label: "Λίστα", icon: FiList },
              { id: "calendar", label: "Ημερολόγιο", icon: FiCalendar },
              { id: "tree", label: "Δέντρο", icon: FiGitBranch },
            ]}
          />
          <DensitySwitch value={density} onChange={setDensity} />
          <GoalPickMenu label="Κατάσταση" icon={FiFilter} value={status} onChange={setStatus} options={[{ id: "all", label: "Όλοι", count: 7 }, { id: "open", label: "Σε εξέλιξη", count: 5 }, { id: "done", label: "Έτοιμοι", count: 2 }]} />
        </div>
      </KitPart>
      <KitPart title="Έτοιμα διαστήματα">
        <div className={pills.row} role="group" aria-label="Διάστημα">
          {LENGTHS.map((name) => (
            <button key={name} type="button" aria-pressed={length === name} className={`${pills.pill} ${length === name ? pills.on : ""}`} onClick={() => setLength(name)}>
              {name}
            </button>
          ))}
        </div>
      </KitPart>
      <KitPart title="Απαντήσεις σε πλακίδια">
        <ChoiceTiles
          label="Τι έγιναν τα λεφτά;"
          value={money}
          onPick={setMoney}
          choices={[
            { key: "spent", icon: "🛍️", title: "Τα ξόδεψα", hint: "Γράφεται έξοδο", side: format(1200) },
            { key: "back", icon: "🏦", title: "Πίσω στα διαθέσιμα", hint: "Μένουν στην κάρτα τους", side: format(1200), sideHint: "Ελεύθερα", sideTone: "income" },
          ]}
        />
      </KitPart>
      <KitPart title="Πολλές μαζί, και μικρές">
        <ChoiceTiles
          label="Ποια χρέη πληρώνεις;"
          values={paid}
          onPick={(key) => setPaid(paid.includes(key) ? paid.filter((one) => one !== key) : [...paid, key])}
          choices={[
            { key: "nikos", title: "Εισιτήρια", hint: "Λήγει 30 Δεκ 2026", side: format(80), sideHint: "Κλείνει" },
            { key: "maria", title: "Δώρο", hint: "Χωρίς ημερομηνία", side: format(45), sideHint: `Μένουν ${format(20)}` },
          ]}
        />
        <div className="mt-3">
          <ChoiceTiles compact label="Τι λογαριασμός είναι;" value={kind} onPick={setKind} choices={[{ key: "bank", icon: "🏦", title: "Τράπεζα" }, { key: "cash", icon: "👛", title: "Μετρητά" }]} />
        </div>
      </KitPart>
      <KitPart title="Ναι ή όχι">
        <YesNoChoice question="Πλήρωσες από κάρτα;" required value={yes} onChange={setYes} yesHint="Βγαίνει από το υπόλοιπό της" whenNo={<p className="small mb-0">Δεν αλλάζει κανένα υπόλοιπο.</p>}>
          <p className="small mb-0">Εδώ ανοίγει ό,τι χρειάζεται το «Ναι».</p>
        </YesNoChoice>
        <YesNoChoice question="Αναπάντητη" value={undefined} onChange={setYes} className="mb-0" />
      </KitPart>
      <KitPart title="Κάθε πότε και ποια μέρα">
        <EveryPicker id="kit-every" label="Κάθε" unitAria="Μονάδα" unit={every.unit} count={every.count} unitText={(unit, count) => UNIT[unit][count === 1 ? 0 : 1]} onChange={(unit, count) => setEvery({ unit, count })} />
        <div className="mt-3">
          <span id="kit-day-label" className="small fw-medium d-block mb-1">
            Μέρα του μήνα
          </span>
          <DayPicker value={day} onChange={setDay} clearable aria-labelledby="kit-day-label" />
        </div>
      </KitPart>
      <KitPart title="Μήνες" note="Ένας ένας, ή από πότε ως πότε.">
        <MonthPicks label="Μήνες με παύση" months={months} onChange={setMonths} hint={`Διάλεξες ${months.length}`} />
        <div className="mt-3">
          <MonthRunGrid label="Από μήνα ως μήνα" from={run[0]} to={run[1]} onChange={(from, to) => setRun([from, to])} pickEndHint="Πάτα και τον τελευταίο" />
        </div>
      </KitPart>
      <KitPart title="Ένας μήνας τη φορά">
        <MonthNav month={month} onChange={setMonth} first={new Date(2025, 0, 1)} now={today} />
      </KitPart>
    </>
  );
}

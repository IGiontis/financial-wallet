import { useState } from "react";
import { FormFeedback, FormGroup, Input, Label } from "reactstrap";
import { DateField } from "../../shared/components/DateField";
import { DecimalInput } from "../../shared/components/DecimalInput";
import { MoneyInput } from "../../shared/components/MoneyInput";
import { NameCheck } from "../../shared/components/NameCheck";
import { RequiredMark } from "../../shared/components/RequiredMark";
import { SearchInput } from "../../shared/components/SearchInput";
import { SelectField, type SelectOption } from "../../shared/components/SelectField";
import { useToday } from "../../shared/hooks/useToday";
import { happenedDayError, toISODay } from "../../shared/utils/dates";
import { matchNameIn } from "../../shared/utils/nameMatch";
import { KitPart } from "./KitPart";

const CATEGORIES: readonly SelectOption[] = [
  { value: "market", label: "Σούπερ μάρκετ", icon: "🛒", group: "Συχνές", hint: "14 κινήσεις" },
  { value: "coffee", label: "Καφές", icon: "☕", group: "Συχνές", hint: "9 κινήσεις" },
  { value: "fuel", label: "Καύσιμα", icon: "⛽", group: "Συχνές", hint: "2 κινήσεις" },
  { value: "home", label: "Σπίτι", icon: "🏠", group: "Όλες" },
  { value: "health", label: "Υγεία", icon: "💊", group: "Όλες" },
  { value: "gifts", label: "Δώρα", icon: "🎁", group: "Όλες" },
  { value: "travel", label: "Ταξίδια", icon: "✈️", group: "Όλες" },
  { value: "clothes", label: "Ρούχα", icon: "👕", group: "Όλες" },
];
const CARDS = CATEGORIES.slice(0, 3).map(({ value }, i) => ({ value, label: ["Όλες οι κάρτες", "Κάρτα μισθοδοσίας", "Πορτοφόλι"][i] }));

/** The fields of a form and of a row of filters, empty, filled, wrong and shut. */
export function FieldsTab() {
  const [amount, setAmount] = useState("125.4");
  const [litres, setLitres] = useState("31.75");
  const [day, setDay] = useState(toISODay(useToday()));
  const [due, setDue] = useState("");
  const [month, setMonth] = useState("2026-12");
  const [category, setCategory] = useState("market");
  const [card, setCard] = useState(CARDS[0].value);
  const [query, setQuery] = useState("");
  const [name, setName] = useState("Ρευμα");

  return (
    <>
      <KitPart title="Ποσό" note="Το νόμισμα σε γκρι κελί στο τέλος. Δέχεται «3,44» και «3.44».">
        <FormGroup>
          <Label for="kit-amount">
            Ποσό
            <RequiredMark />
          </Label>
          <MoneyInput id="kit-amount" required value={amount} onChange={setAmount} />
        </FormGroup>
        <FormGroup>
          <Label for="kit-amount-wrong">Με λάθος</Label>
          <MoneyInput id="kit-amount-wrong" invalid value="" onChange={() => undefined}>
            <FormFeedback>Γράψε ένα ποσό πάνω από το μηδέν.</FormFeedback>
          </MoneyInput>
        </FormGroup>
        <MoneyInput size="sm" ariaLabel="Μικρό και κλειστό" disabled value="40" onChange={() => undefined} />
      </KitPart>
      <KitPart title="Μέρα και μήνας">
        <FormGroup>
          <Label for="kit-day">Πότε έγινε (ως σήμερα)</Label>
          <DateField id="kit-day" happened value={day} onChange={setDay} invalid={!!happenedDayError(day)} />
        </FormGroup>
        <FormGroup>
          <Label for="kit-due">Πότε λήγει (άδειο)</Label>
          <DateField id="kit-due" clearable value={due} onChange={setDue} />
        </FormGroup>
        <Label for="kit-month">Μήνας</Label>
        <DateField id="kit-month" month value={month} onChange={setMonth} />
      </KitPart>
      <KitPart title="Λέξεις και αριθμός">
        <FormGroup>
          <Label for="kit-text">Περιγραφή</Label>
          <Input id="kit-text" placeholder="π.χ. ψώνια της εβδομάδας" />
        </FormGroup>
        <FormGroup>
          <Label for="kit-litres">Λίτρα</Label>
          <DecimalInput id="kit-litres" value={litres} onChange={setLitres} />
        </FormGroup>
        <Label for="kit-notes">Σημειώσεις</Label>
        <Input id="kit-notes" type="textarea" rows={2} />
      </KitPart>
      <KitPart title="Επιλογή από λίστα" note="Με αναζήτηση μέσα από 8 επιλογές και πάνω· στο κινητό φύλλο από κάτω.">
        <FormGroup>
          <Label for="kit-category">
            Κατηγορία
            <RequiredMark />
          </Label>
          <SelectField id="kit-category" label="Κατηγορία" required options={CATEGORIES} value={category} onChange={setCategory} />
        </FormGroup>
        <FormGroup>
          <Label for="kit-category-wrong">Με λάθος</Label>
          <SelectField id="kit-category-wrong" label="Με λάθος" invalid placeholder="Διάλεξε" options={CATEGORIES} value={null} onChange={setCategory} />
        </FormGroup>
        <Label for="kit-category-shut">Κλειστή</Label>
        <SelectField id="kit-category-shut" label="Κλειστή" disabled options={CATEGORIES} value="home" onChange={setCategory} />
      </KitPart>
      <KitPart title="Μια γραμμή φίλτρων, ένα ύψος">
        <div className="d-flex flex-wrap gap-2">
          <SearchInput value={query} onChange={setQuery} placeholder="Βρες κίνηση" />
          <SelectField label="Κάρτα" inline options={CARDS} value={card} onChange={setCard} />
          <SearchInput size="sm" value="σκλαβ" onChange={() => undefined} ariaLabel="Μικρή αναζήτηση" />
        </div>
      </KitPart>
      <KitPart title="Όνομα που υπάρχει ήδη" note="Γράψε «Ρεύμα» για το ίδιο ή «Ρευματα» για το παρόμοιο.">
        <Label for="kit-name">Όνομα</Label>
        <Input id="kit-name" value={name} onChange={(event) => setName(event.target.value)} />
        <NameCheck match={matchNameIn(name, ["Ρεύμα", "Νερό"])} onUse={() => setName("Ρεύμα")} />
      </KitPart>
    </>
  );
}

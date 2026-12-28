import { useState } from "react";
import { FiArrowDownLeft, FiArrowUpRight, FiChevronLeft, FiChevronRight } from "react-icons/fi";
import { useTranslation } from "react-i18next";
import { BankCard, NoCard } from "../accounts/BankCard";
import { CARD_COLORS } from "../accounts/accountTones";
import { ActionButton } from "../../shared/buttons";
import { ZoomButton, ZoomModal } from "../../shared/components/ChartZoom";
import { HeroCard } from "../../shared/components/HeroCard";
import { MoneyTile } from "../../shared/components/MoneyTile";
import { MonthBars } from "../../shared/components/MonthBars";
import { MonthColumns } from "../../shared/components/MonthColumns";
import { PageSummary } from "../../shared/components/PageSummary";
import { RecordTop } from "../../shared/components/RecordTop";
import { SegmentedBar } from "../../shared/components/SegmentedBar";
import { Sparkline } from "../../shared/components/Sparkline";
import step from "../../shared/css/StepButton.module.css";
import { useCurrencyConverter } from "../../shared/hooks/useCurrencyConverter";
import { RollingFigure } from "../../shared/motion/RollingFigure";
import { StepSlide } from "../../shared/motion/StepSlide";
import { formatMonthYear } from "../../shared/utils/dates";
import { signedMoney } from "../calendar/signedMoney";
import { KitPart } from "./KitPart";

const TOTALS = [632.19, 540, 610.4, 498.75, 702.1, 581.01, 655, 612.3, 590.9, 804.6, 577.25, 640];
const PAYMENTS = [
  { id: "rent", label: "Ενοίκιο", amount: 420, done: true },
  { id: "power", label: "Ρεύμα", amount: 81.7, done: true },
  { id: "water", label: "Νερό", amount: 34.5, done: false },
  { id: "net", label: "Ίντερνετ", amount: 32.9, done: false },
];

/** The cards that say a figure: one hero, tiles, accounts, a month and a year. */
export function CardsTab() {
  const { format } = useCurrencyConverter();
  const { i18n } = useTranslation();
  const language = i18n.resolvedLanguage ?? "en";
  const [balance, setBalance] = useState(13327.93);
  const [at, setAt] = useState(0);
  const [zoom, setZoom] = useState(false);
  const [card, setCard] = useState<string>("blue");
  const nothing = () => undefined;

  const months = TOTALS.map((total, i) => {
    const start = new Date(2027, i, 1);
    return { start, total, title: `${formatMonthYear(start, language)}: ${format(total)}` };
  });
  const year = <MonthColumns months={months} formatCurrency={format} label="Ο χρόνος" onOpen={nothing} marks={{ high: { tone: "expense", word: "Ακριβότερος" }, low: { tone: "income", word: "Φθηνότερος" } }} />;

  return (
    <>
      <KitPart title="Hero" note="Ένα σε κάθε σελίδα· εδώ και τα τρία, για σύγκριση.">
        <div className="d-flex flex-column gap-3">
          <HeroCard label="Έχεις σε τράπεζες και μετρητά" value={format(balance)} />
          <HeroCard tone="expense" label="Χρωστάς" value={format(1800)} percent={40} start={`Έδωσες ${format(1200)}`} end={`από ${format(3000)}`} />
          <HeroCard tone="income" label="Σου χρωστάνε" value={format(250)} percent={100} start={`Πήρες ${format(250)}`} end={`από ${format(250)}`} />
        </div>
      </KitPart>
      <KitPart title="Πλακίδια ποσών">
        <div className="row g-2">
          <div className="col-6">
            <MoneyTile label="Μπήκαν" value={format(1977.88)} tone="income" icon={FiArrowDownLeft} sub="Μισθός και ενοίκιο" />
          </div>
          <div className="col-6">
            <MoneyTile label="Βγήκαν" value={format(1486.99)} tone="expense" icon={FiArrowUpRight} sub="34 κινήσεις" />
          </div>
          <div className="col-6">
            <MoneyTile label="Καθαρό" value={format(490.89)} />
          </div>
          <div className="col-6">
            <MoneyTile label="Επόμενος μήνας" value={format(581.01)} sub="Ανοίγει" onOpen={nothing} />
          </div>
          <div className="col-6">
            <div className="tone-tile tone-tile-income p-2 h-100">
              <div className="small">Σου χρωστάνε</div>
              <strong>{format(250)}</strong>
            </div>
          </div>
        </div>
      </KitPart>
      <KitPart title="Η κορυφή μιας εγγραφής" note="Στα στοιχεία της, και μεγάλη στον έλεγχο μιας φόρμας.">
        <RecordTop icon="🛒" name="Σούπερ μάρκετ της γειτονιάς" meta="Σούπερ μάρκετ" figure={signedMoney(-42.18, format)} tone="expense" />
        <hr />
        <RecordTop large icon="🎯" tint="var(--goal)" name="Διακοπές" meta="Στόχος" figure={format(1200)} line="Θέλεις να μαζέψεις" />
      </KitPart>
      <KitPart title="Ποσό που αλλάζει" note="Γυρίζουν μόνο τα ψηφία που άλλαξαν· με τα ‹ › όλα έρχονται από το πλάι.">
        <div className="d-flex flex-wrap align-items-center gap-3 mb-3">
          <strong style={{ fontSize: "var(--fs-display)" }}>
            <RollingFigure>{format(balance)}</RollingFigure>
          </strong>
          <ActionButton intent="secondary" size="sm" onClick={() => setBalance(balance === 13327.93 ? 13286.75 : 13327.93)}>
            Άλλαξέ το
          </ActionButton>
        </div>
        <div className="d-flex align-items-center gap-2">
          <button type="button" className={step.step} aria-label="Πριν" disabled={at === 0} onClick={() => setAt(at - 1)}>
            <FiChevronLeft aria-hidden />
          </button>
          <StepSlide at={at}>{months[at].title}</StepSlide>
          <button type="button" className={step.step} aria-label="Μετά" disabled={at === months.length - 1} onClick={() => setAt(at + 1)}>
            <FiChevronRight aria-hidden />
          </button>
        </div>
      </KitPart>
      <KitPart title="Κάρτες και πορτοφόλι" wide>
        <div className="row g-3">
          {CARD_COLORS.map((finish) => (
            <div key={finish} className="col-6 col-md-3">
              <BankCard name={`Κάρτα ${finish}`} kind="bank" finish={finish} amount={format(1240.5)} note="26 Δεκ 2026" selected={card === finish} onClick={() => setCard(finish)} label={`Κάρτα ${finish}`} />
            </div>
          ))}
          <div className="col-6 col-md-3">
            <BankCard name="Πορτοφόλι" kind="cash" finish="cash" amount={format(530.82)} selected={card === "cash"} onClick={() => setCard("cash")} label="Πορτοφόλι" />
          </div>
          <div className="col-6 col-md-3">
            <BankCard name="Άδεια κάρτα" kind="bank" finish="blue" amount={format(0)} disabled onClick={nothing} label="Άδεια κάρτα" />
          </div>
          <div className="col-6 col-md-3">
            <NoCard title="Χωρίς κάρτα" hint="Δεν αλλάζει υπόλοιπο" selected={card === "none"} onClick={() => setCard("none")} />
          </div>
        </div>
      </KitPart>
      <KitPart title="Σύνοψη μήνα και χρόνου" wide>
        <PageSummary
          month={{ title: "Μένουν να πληρωθούν", name: "Δεκέμβριος", amount: format(67.4), of: `από ${format(569.1)}`, tone: "expense", donePct: 88, barLabel: "Πληρώθηκε το 88%", onOpen: nothing, openLabel: "Άνοιξε τον μήνα", line: { text: "Νερό, άργησε 3 μέρες", amount: format(34.5), late: true, onOpen: nothing } }}
          tiles={[{ label: "Τον άλλο μήνα", value: format(632.19), onOpen: nothing }, { label: "Συνήθως τον μήνα", value: format(603.8) }]}
          ahead={{ title: "Οι επόμενοι 12 μήνες", total: format(7444.5), months, formatCurrency: format, onOpen: nothing }}
        />
      </KitPart>
      <KitPart title="Μήνες σε μπάρες">
        <MonthBars months={months.slice(0, 6).map((month, i) => ({ ...month, paid: i === 0 ? 300 : 0 }))} formatCurrency={format} locale={language} label="Έξι μήνες" highs={[months[4]]} lows={[months[3]]} highTone="expense" lowTone="income" paidLegend="Πληρωμένα" />
      </KitPart>
      <KitPart title="Μπάρα από κομμάτια και μικρή γραμμή">
        <SegmentedBar segments={PAYMENTS} label="2 από 4 πληρωμένα" describe={({ label, amount, done }) => `${label} · ${format(amount)} · ${done ? "πληρωμένο" : "μένει"}`} />
        <Sparkline className="w-100 mt-3" values={TOTALS.slice(0, 8)} slots={12} tone="var(--chart-net)" dot label="Το υπόλοιπο ως σήμερα" />
      </KitPart>
      <KitPart title="Γράφημα που μεγαλώνει" note="Το μάτι το ανοίγει σε παράθυρο.">
        <div className="d-flex justify-content-end mb-2">
          <ZoomButton onClick={() => setZoom(true)} />
        </div>
        {year}
        <ZoomModal open={zoom} onClose={() => setZoom(false)} title="Ο χρόνος, μήνα μήνα" hint="Τα ίδια ποσά, σε όλο το παράθυρο." fit>
          {year}
        </ZoomModal>
      </KitPart>
    </>
  );
}

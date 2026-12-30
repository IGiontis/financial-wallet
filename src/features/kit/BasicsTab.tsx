import { BritishFlag, GreekFlag } from "../../shared/components/Flags";
import { useCurrencyConverter } from "../../shared/hooks/useCurrencyConverter";
import { toneChip, type Tone } from "../../shared/utils/tone";
import { KitPart } from "./KitPart";
import { LEFT_OUT } from "./leftOut";
import styles from "./css/Kit.module.css";

const COLOURS: Record<string, readonly string[]> = {
  Επιφάνειες: ["--page", "--page-inset", "--surface", "--surface-raised", "--neutral-soft", "--border", "--border-soft"],
  Γράμματα: ["--text", "--text-2", "--placeholder", "--link", "--link-hover"],
  "Το χρώμα της εφαρμογής": ["--brand", "--brand-hover", "--brand-active", "--brand-soft", "--brand-edge", "--brand-text", "--focus"],
  "Τι σημαίνει το ποσό": ["--income", "--expense", "--goal", "--invest", "--pending", "--success-solid", "--danger-solid", "--warning-solid"],
  "Ομάδες του μενού": ["--shell-mid", "--shell-daily-day", "--shell-plan-day", "--shell-holdings-day", "--add-group-standing", "--add-group-daily", "--add-group-plan", "--add-group-holdings"],
};

const TONES: Record<Tone, string> = { income: "Έσοδο", expense: "Έξοδο", goal: "Στόχος", invest: "Επένδυση", pending: "Εκκρεμεί" };

const SIZES = ["--fs-display", "--fs-title", "--fs-figure", "--fs-body", "--fs-lead", "--fs-text", "--fs-small", "--fs-caption"];

const CORNERS = [
  { kind: "Hero", style: { borderRadius: "var(--radius-hero)" } },
  { kind: "Παράθυρο", style: { borderRadius: "var(--radius-modal)" } },
  { kind: "Κάρτα", style: { borderRadius: "var(--radius-card)" } },
  { kind: "Μέσα σε κάρτα", style: { borderRadius: "var(--radius-inset)" } },
  { kind: "Πλακίδιο", style: { borderRadius: "var(--radius-tile)" } },
  { kind: "Κουμπί", style: { borderRadius: "var(--radius-button)" } },
  { kind: "Μικρό κουμπί", style: { borderRadius: "var(--radius-button-sm)" } },
  { kind: "Πεδίο", style: { borderRadius: "var(--radius-field)" } },
  { kind: "Εικονίδιο", style: { borderRadius: "var(--radius-icon)" } },
  { kind: "Κελί", style: { borderRadius: "var(--radius-cell)" } },
  { kind: "Σημάδι", style: { borderRadius: "var(--radius-mark)" } },
  { kind: "Χάπι", style: { borderRadius: "var(--radius-pill)" } },
];

const LEVELS = [
  { name: "0 · Σελίδα", what: "λίστες, φόντο", background: "var(--page)", boxShadow: "none" },
  { name: "1 · Κάρτα", what: "σε ηρεμία", background: "var(--surface)", boxShadow: "var(--shadow-sm)" },
  { name: "2 · Υψωμένο", what: "μενού, πέρασμα", background: "var(--surface-raised)", boxShadow: "var(--shadow-md)" },
  { name: "3 · Παράθυρο", what: "διάλογοι, φύλλα", background: "var(--surface-raised)", boxShadow: "var(--shadow-lg)" },
];

/** What every piece is made of: colours by role, sizes, corners, elevation. */
export function BasicsTab() {
  const { format } = useCurrencyConverter();
  return (
    <>
      {Object.entries(COLOURS).map(([title, roles]) => (
        <KitPart key={title} title={title}>
          <div className={styles.swatches}>
            {roles.map((role) => (
              <div key={role} className={styles.swatch}>
                <div className={styles.colour} style={{ background: `var(${role})` }} />
                {role}
              </div>
            ))}
          </div>
        </KitPart>
      ))}
      <KitPart title="Ετικέτες σε τόνο" note="Η δεύτερη σειρά είναι η έντονη, για το διαλεγμένο.">
        {(["calm", "strong"] as const).map((shade) => (
          <div key={shade} className="d-flex flex-wrap gap-2 mb-2">
            {(Object.keys(TONES) as Tone[]).map((tone) => (
              <span key={tone} className="badge rounded-pill" style={toneChip(tone, shade === "strong")}>
                {TONES[tone]}
              </span>
            ))}
          </div>
        ))}
      </KitPart>
      <KitPart title="Μεγέθη γραμμάτων">
        {SIZES.map((size) => (
          <p key={size} className="mb-1" style={{ fontSize: `var(${size})` }}>
            Μισθός {format(1250)} <span className="text-body-secondary">{size}</span>
          </p>
        ))}
      </KitPart>
      <KitPart title="Γωνίες">
        <div className={styles.swatches}>
          {CORNERS.map(({ kind, style }) => (
            <div key={kind} className={styles.shape} style={style}>
              {kind}
            </div>
          ))}
        </div>
      </KitPart>
      <KitPart title="Ανύψωση">
        <div className="d-flex flex-column gap-3">
          {LEVELS.map(({ name, what, ...look }) => (
            <div key={name} className={styles.level} style={look}>
              <strong className="d-block">{name}</strong>
              <span className="small text-body-secondary">{what}</span>
            </div>
          ))}
        </div>
      </KitPart>
      <KitPart title="Σημαίες">
        <div className="d-flex gap-2">
          <GreekFlag />
          <BritishFlag />
        </div>
      </KitPart>
      <KitPart title="Δεν φαίνονται εδώ">
        <ul className="small mb-0 ps-3">
          {Object.entries(LEFT_OUT).map(([path, why]) => (
            <li key={path} className="text-break mb-1">
              <strong>{path.split("/").pop()?.replace(".tsx", "")}</strong>: {why}
            </li>
          ))}
        </ul>
      </KitPart>
    </>
  );
}

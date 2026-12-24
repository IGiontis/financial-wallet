import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { toneChip } from "../../../shared/utils/tone";
import wiz from "../../../shared/css/Wizard.module.css";
import type { ReviewColors } from "./reviewPalettes";

export function GridCell({ label, value, fullWidth = false, accent }: { label: string; value: string; fullWidth?: boolean; accent?: string }) {
  return (
    <div
      style={{
        gridColumn: fullWidth ? "1 / -1" : undefined,
        border: "1px solid var(--color-border-tertiary)",
        borderRadius: "var(--radius-tile)",
        padding: "8px 10px",
        background: "var(--color-surface)",
      }}
    >
      <p style={{ fontSize: "var(--fs-caption)", fontWeight: 600, letterSpacing: "0.05em", textTransform: "uppercase", color: "var(--color-text-secondary)", margin: "0 0 3px" }}>{label}</p>
      <p style={{ fontSize: "var(--fs-text)", fontWeight: 600, color: accent ?? "var(--color-text-primary)", margin: 0 }}>{value}</p>
    </div>
  );
}

export function SectionHead({ label }: { label: string }) {
  return (
    <p style={{ fontSize: "var(--fs-caption)", fontWeight: 600, letterSpacing: "0.07em", textTransform: "uppercase", color: "var(--color-text-secondary)", margin: "12px 0 6px" }}>{label}</p>
  );
}

export interface FuelCell {
  label: string;
  value: string;
}

export interface TransactionReviewBodyProps {
  subtitle: string;
  description: string;
  categoryIcon: string;
  categoryName: string;
  primaryBadge: string;
  secondaryBadge?: string;
  /** What the secondary badge says, untranslated — it picks the badge colour. */
  secondaryBadgeKind?: "deposit" | "withdrawal";
  colors: ReviewColors;
  amount: number;
  formatAmount: (n: number) => string;
  dateFormatted: string;
  notes?: string;
  fuelCells?: FuelCell[];
  /**
   * The expense of a CLEARING bill (owner, 2026-11-26): one more box saying it
   * closed several months at once, and which — «Κλείνει 4 μήνες: Ιούλ – Οκτ 2026».
   */
  clearing?: string;
  hideCategoryLabel?: boolean;
  gradientFrom?: string;
  gradientTo?: string;
  /** The card or cash, as a chip under the name and a cell: «Μπήκαν σε Revolut». */
  account?: { label: string; name: string };
  /** When it was written down: «16:33», or with its day when that was another one. */
  recordedAt?: string;
  /** Shown under the subtitle, before the amount: the card (`ReviewCard`) — WHERE before HOW MUCH. */
  lead?: ReactNode;
}

export function TransactionReviewBody({
  subtitle,
  description,
  categoryIcon,
  categoryName,
  primaryBadge,
  secondaryBadge,
  secondaryBadgeKind,
  colors,
  amount,
  formatAmount,
  dateFormatted,
  notes,
  fuelCells,
  clearing,
  hideCategoryLabel = false,
  gradientFrom,
  gradientTo,
  account,
  recordedAt,
  lead,
}: TransactionReviewBodyProps) {
  const { t } = useTranslation();
  const hasGradient = !!(gradientFrom && gradientTo);

  const heroBorderStyle = hasGradient
    ? {
        background: `linear-gradient(var(--color-surface), var(--color-surface)) padding-box, linear-gradient(135deg, ${gradientFrom}, ${gradientTo}) border-box`,
        border: "2px solid transparent",
      }
    : {
        border: `2px solid ${colors.cardBorder}`,
      };

  const heroInnerBg = hasGradient ? `linear-gradient(135deg, ${gradientFrom}22, ${gradientTo}18)` : colors.heroBg;


  return (
    <>
      <p style={{ fontSize: "var(--fs-text)", color: "var(--color-text-secondary)", marginBottom: "1rem" }}>{subtitle}</p>
      {lead && <div className="mb-3">{lead}</div>}

      <div
        style={{
          ...heroBorderStyle,
          borderRadius: "var(--radius-card)",
          overflow: "hidden",
          marginBottom: 16,
        }}
      >
        <div
          style={{
            background: heroInnerBg,
            borderBottom: hasGradient ? `1px solid transparent` : `1px solid ${colors.heroBorder}`,
            backgroundImage: hasGradient ? `linear-gradient(135deg, ${gradientFrom}22, ${gradientTo}18)` : undefined,
            padding: "14px 16px",
            display: "flex",
            alignItems: "center",
            gap: 12,
          }}
        >
          <div style={{ flex: 1, minWidth: 0 }}>
            <p style={{ fontSize: "var(--fs-lead)", fontWeight: 700, margin: 0, color: colors.nameTxt, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{description}</p>
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6, marginTop: 3 }}>
              {!hideCategoryLabel && (
                <span style={{ fontSize: "var(--fs-small)", color: colors.subTxt }}>
                  {categoryIcon} {categoryName}
                </span>
              )}
              <span style={{ fontSize: "var(--fs-caption)", fontWeight: 600, whiteSpace: "nowrap", padding: "1px 7px", borderRadius: "var(--radius-pill)", background: colors.badgeBg, color: colors.badgeTxt }}>{primaryBadge}</span>
              {secondaryBadge && (
                <span
                  style={{
                    fontSize: "var(--fs-caption)",
                    fontWeight: 600,
                    whiteSpace: "nowrap",
                    padding: "1px 7px",
                    borderRadius: "var(--radius-pill)",
                    ...toneChip(secondaryBadgeKind === "deposit" ? "expense" : "income"),
                  }}
                >
                  {secondaryBadge}
                </span>
              )}
            </div>
            {account && (
              <span
                className="d-inline-flex align-items-center mt-2"
                style={{ fontSize: "var(--fs-small)", fontWeight: 600, gap: 4, padding: "2px 9px", borderRadius: "var(--radius-pill)", border: `1px solid ${colors.amtTxt}`, color: colors.amtTxt, maxWidth: "100%" }}
              >
                <span aria-hidden>🏦</span>
                <span className="text-truncate">
                  {account.label} {account.name}
                </span>
              </span>
            )}
          </div>
          {/* The figure, and under it the short line that says what it is —
              rule 15c (owner, 2026-11-19): on a review step a figure alone is
              never enough. Which way it goes comes from the palette's own sign
              (`reviewPalettes.ts`), so every caller gets it without passing
              anything: «−» money out, «+» money in, neither for a goal's or an
              investment's own movement. */}
          <div style={{ flexShrink: 0, textAlign: "right" }}>
            <p style={{ fontSize: "var(--stat-figure-size)", fontWeight: 700, margin: 0, color: colors.amtTxt }}>
              {colors.sign}
              {formatAmount(amount)}
            </p>
            <span className={wiz.wizSub}>{t(colors.sign === "−" ? "transactions.amountNoteOut" : colors.sign === "+" ? "transactions.amountNoteIn" : "transactions.amountNotePlain")}</span>
          </div>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
        <GridCell label={t("common.date")} value={dateFormatted} />
        <GridCell label={t("common.category")} value={`${categoryIcon} ${categoryName}`} />
        <GridCell label={t("common.amount")} value={formatAmount(amount)} accent={colors.amtTxt} />
        <GridCell label={t("common.type")} value={primaryBadge} accent={colors.amtTxt} />
        {account && <GridCell label={account.label} value={account.name} />}
        {recordedAt && <GridCell label={t("transactions.view.recorded")} value={recordedAt} />}
        {clearing && <GridCell label={t("bills.clear.boxLabel")} value={clearing} fullWidth />}
        {notes && <GridCell label={t("common.notes")} value={notes} fullWidth />}
      </div>

      {fuelCells && fuelCells.length > 0 && (
        <>
          <SectionHead label={t("transactions.fuelDetails")} />
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            {fuelCells.map((cell) => (
              <GridCell key={cell.label} label={cell.label} value={cell.value} />
            ))}
          </div>
        </>
      )}
    </>
  );
}

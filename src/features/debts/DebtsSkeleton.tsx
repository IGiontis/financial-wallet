import type { CSSProperties, ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { HeroSkeleton } from "../../shared/components/HeroCard";
import { MoneyTile } from "../../shared/components/MoneyTile";
import { Skeleton, SkeletonCard, SkeletonControl, SkeletonRows, SkeletonTitle, SkeletonTrack } from "../../shared/components/Skeletons";
import { bar } from "../../shared/utils/skeletonBar";
import { useLocalStorage } from "../../shared/hooks/useLocalStorage";
import { useNarrowScreen } from "../../shared/hooks/useNarrowScreen";
import stacks from "../../shared/css/Stacks.module.css";
import { DEBTS_BY_KEY, type DebtsBy } from "./debtsBy";
import type { PageTabOf } from "../../shared/utils/pageTabLists";

// «Χρέη & δάνεια» until the debts come. The route loader draws it too (`lib/routeSkeletons`), so it takes nothing of the
// page's own large stylesheet: tokens and shared pieces only.

const text: CSSProperties = { fontSize: "var(--fs-text)" };
const lead: CSSProperties = { fontSize: "var(--fs-lead)" };

/** One debt of a list: initials, name over what it is over how much is gone, the amount over its share. */
const debtRow = (i: number) => (
  <div key={i} className="d-flex align-items-center gap-3" style={{ padding: "var(--space-2) var(--space-1)", borderTop: i ? "1px solid var(--color-border-tertiary)" : undefined }}>
    <Skeleton circle width={36} height={36} />
    <div style={{ flex: 1, minWidth: 0 }}>
      <div style={lead}>{bar(`${50 + ((i * 17) % 30)}%`)}</div>
      <div className="small">{bar("70%")}</div>
      <div className="mt-1">
        <SkeletonTrack height={5} />
      </div>
    </div>
    <div className="text-end">
      <div style={lead}>{bar(70)}</div>
      <div style={{ fontSize: "var(--fs-caption)" }}>{bar(80)}</div>
    </div>
  </div>
);

export function DebtsSkeleton({ tab }: { tab: PageTabOf<"debts"> }) {
  const { t } = useTranslation();
  const phone = useNarrowScreen("(max-width: 575.98px)");
  const [by] = useLocalStorage<DebtsBy>(DEBTS_BY_KEY, "person");

  if (tab === "plan")
    return (
      <div className="pt-3" aria-busy>
        <SkeletonCard style={text}>
          <div className="fw-semibold mb-2" style={lead}>
            {t("debtOrder.title")}
          </div>
          <p className="text-body-secondary">{t("debtOrder.note")}</p>
          <SkeletonRows count={1} />
          <div className="d-flex flex-wrap align-items-center gap-2 mt-3 pt-2 text-body-secondary">
            {t("debtOrder.extra")}
            <SkeletonControl height={31} width={214} />
          </div>
          <p className="text-body-secondary mt-2 mb-0">{t("debtOrder.prompt")}</p>
        </SkeletonCard>
      </div>
    );

  if (tab === "archive")
    return (
      <SkeletonCard>
        <div aria-busy>{[0, 1, 2].map(debtRow)}</div>
      </SkeletonCard>
    );

  // What you owe, what you are owed, and the net between them; under the bar on a phone, as the page's own scale.
  const side = (label: ReactNode, align?: "center" | "end") => (
    <div style={{ textAlign: align }}>
      <div style={{ fontSize: "var(--stat-tile-label-size)", color: "var(--color-text-secondary)" }}>{label}</div>
      <div style={{ fontSize: "var(--stat-tile-figure-size)", lineHeight: 1.15 }}>{bar(96)}</div>
    </div>
  );
  return (
    <div aria-busy>
      <SkeletonCard className="mb-3" style={{ padding: "var(--space-4)" }}>
        <div className="d-flex justify-content-between gap-3">
          {side(t("debts.youOwe"))}
          {!phone && side(t("debts.netShort"), "center")}
          {side(t("debts.balanceOwed"), "end")}
        </div>
        <div className="mt-2">
          <SkeletonTrack height={10} />
        </div>
        {phone && <div className="text-center mt-2">{bar("60%")}</div>}
      </SkeletonCard>
      <SkeletonControl className="mb-3" width={210} />
      <div className="row g-3">
        {(["debts.sideOwe", "debts.sideOwed"] as const).map((title, i) => (
          <div key={title} className="col-12 col-lg-6">
            <SkeletonCard className="h-100">
              <SkeletonTitle value title={t(title)} />
              {by === "month" ? (
                <div className={stacks.stacks}>
                  <div className={stacks.year}>{bar(56)}</div>
                  <div className={stacks.stack}>
                    <div className={stacks.head}>
                      <span className={stacks.title}>{bar(90)}</span>
                      <span className={stacks.headTotals}>{bar(96)}</span>
                    </div>
                    <div className="px-2">{debtRow(0)}</div>
                  </div>
                </div>
              ) : i === 0 ? (
                [0, 1].map(debtRow)
              ) : (
                debtRow(0)
              )}
            </SkeletonCard>
          </div>
        ))}
      </div>
    </div>
  );
}

/** One person's debts, or one loan: what is left over its two buttons, beside its payments on a wide screen. */
export function DebtSkeleton({ loan = false }: { loan?: boolean }) {
  const { t } = useTranslation();
  const wide = !useNarrowScreen("(max-width: 1199.98px)");
  const column: CSSProperties = { display: "flex", flexDirection: "column", gap: "var(--space-3)", minWidth: 0 };
  return (
    <div aria-busy style={{ display: "grid", gap: "var(--space-3)", maxWidth: "72rem", gridTemplateColumns: wide ? "minmax(0, 5fr) minmax(0, 6fr)" : undefined, alignItems: "start" }}>
      <div style={column}>
        <HeroSkeleton bar />
        <div className="d-flex gap-2">
          <div style={{ flex: 1 }}>
            <SkeletonControl height={44} />
          </div>
          <SkeletonControl height={44} width={113} />
        </div>
        {loan && (
          <div className="d-flex gap-2">
            {(["debts.statInstalment", "debts.statPaymentsLeft", "debts.statRate"] as const).map((label) => (
              <div key={label} className="d-grid" style={{ flex: 1, minWidth: 0 }}>
                <MoneyTile pending label={t(label)} bars={{ sub: true }} />
              </div>
            ))}
          </div>
        )}
        <SkeletonCard style={{ padding: "var(--space-4)" }}>
          <div className="fw-semibold">{t("debts.howAmount")}</div>
        </SkeletonCard>
      </div>
      <SkeletonCard style={{ padding: "var(--space-4)" }}>
        <SkeletonTitle title={t("debts.tabPayments")} />
        <SkeletonRows icon={false} count={loan ? 5 : 1} />
      </SkeletonCard>
    </div>
  );
}

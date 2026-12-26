import { useState } from "react";
import { useTranslation } from "react-i18next";
import { FiChevronRight } from "react-icons/fi";
import { Modal, ModalBody, ModalHeader } from "reactstrap";
import type { InvestmentContribution, InvestmentGoalWithStats } from "../../../shared/types/IndexTypes";
import { PageWaiting } from "../../../shared/components/PageWaiting";
import { SkeletonRows } from "../../../shared/components/Skeletons";
import { motionClass } from "../../../shared/feedback/listMotion";
import { noAnswerYet, usePageLoad } from "../../../shared/hooks/usePageLoad";
import { usePendingRecords } from "../../../shared/hooks/usePendingRecords";
import i18n from "../../../i18n";
import { useContributions } from "../useInvestments";
import { DepositWindow } from "./DepositWindow";
import { formatDate, toDate } from "./goalDisplay";
import styles from "./css/GoalHistory.module.css";

type HistoryTab = "all" | "deposits" | "withdrawals";

const historyTabLabel = (tab: HistoryTab): string =>
  i18n.t(tab === "all" ? "investments.historyTabAll" : tab === "deposits" ? "investments.historyTabDeposits" : "investments.historyTabWithdrawals");

const HISTORY_EMPTY_KEYS: Record<HistoryTab, string> = {
  all: "investments.noContributionsYet",
  deposits: "investments.noDepositsYet",
  withdrawals: "investments.noWithdrawalsYet",
};

function HistorySummaryBar({
  totalDeposited,
  totalWithdrawn,
  totalSaved,
  totalGain = 0,
  formatCurrency,
}: {
  totalDeposited: number;
  totalWithdrawn: number;
  totalSaved: number;
  totalGain?: number;
  formatCurrency: (n: number) => string;
}) {
  const cells = [
    { label: i18n.t("goals.deposited"), value: formatCurrency(totalDeposited), color: "var(--color-income)" },
    { label: i18n.t("goals.withdrawn"), value: formatCurrency(totalWithdrawn), color: "var(--color-expense)" },
    ...(totalGain > 0 ? [{ label: i18n.t("goals.gain"), value: formatCurrency(totalGain), color: "var(--color-income)" }] : []),
    { label: i18n.t("goals.netSaved"), value: formatCurrency(totalSaved), color: "var(--color-text-primary)" },
  ];
  // Three on a line; four as two and two, so no amount is squeezed on a phone.
  const perRow = cells.length === 4 ? 2 : 3;
  const rule = "0.5px solid var(--color-border-tertiary)";
  return (
    <div style={{ display: "grid", gridTemplateColumns: `repeat(${perRow}, minmax(0, 1fr))`, borderBottom: rule }}>
      {cells.map((c, i) => (
        <div key={c.label} style={{ textAlign: "center", padding: "10px var(--space-2)", borderLeft: i % perRow > 0 ? rule : "none", borderTop: i >= perRow ? rule : "none" }}>
          <p style={{ fontSize: "var(--fs-caption)", fontWeight: 500, letterSpacing: "0.06em", textTransform: "uppercase", color: "var(--color-text-secondary)", margin: "0 0 2px" }}>{c.label}</p>
          <p style={{ fontSize: "var(--fs-lead)", fontWeight: 600, margin: 0, color: c.color }}>{c.value}</p>
        </div>
      ))}
    </div>
  );
}

function HistoryTabBar({ active, counts, onChange }: { active: HistoryTab; counts: Record<HistoryTab, number>; onChange: (tab: HistoryTab) => void }) {
  return (
    <div style={{ display: "flex", borderBottom: "0.5px solid var(--color-border-tertiary)" }}>
      {(["all", "deposits", "withdrawals"] as HistoryTab[]).map((tab) => {
        const isActive = active === tab;
        return (
          <button
            key={tab}
            onClick={() => onChange(tab)}
            style={{
              flex: 1,
              fontSize: "var(--fs-small)",
              fontWeight: isActive ? 600 : 400,
              padding: "var(--space-2) 0",
              textAlign: "center",
              background: "none",
              border: "none",
              borderBottom: isActive ? "2px solid var(--bs-primary)" : "2px solid transparent",
              color: isActive ? "var(--color-text-primary)" : "var(--color-text-secondary)",
              cursor: "pointer",
              transition: "color 0.15s",
            }}
          >
            {historyTabLabel(tab)}
            <span style={{ marginLeft: 5, fontSize: "var(--fs-caption)", color: isActive ? "var(--bs-primary)" : "var(--color-text-secondary)" }}>({counts[tab]})</span>
          </button>
        );
      })}
    </div>
  );
}

function ContributionRow({ contribution, formatCurrency, onOpen }: { contribution: InvestmentContribution; formatCurrency: (n: number) => string; /** Absent on a withdrawal: it is undone where it was made. */ onOpen?: () => void }) {
  const { pendingClass, busy } = usePendingRecords();
  const isDeposit = contribution.contributionType === "deposit";
  const color = isDeposit ? "var(--color-income)" : "var(--color-expense)";
  const className = `${styles.row} ${motionClass("investmentContributions", contribution.id)} ${pendingClass("investmentContributions", contribution.id)}`;
  const parts = (
    <>
      <span className={styles.dot} style={{ background: color }} aria-hidden />
      <span className={styles.day}>{formatDate(toDate(contribution.date))}</span>
      <span className={styles.note}>{contribution.notes || "—"}</span>
      <span className={styles.amount} style={{ color }}>
        {isDeposit ? "+" : "−"}
        {formatCurrency(contribution.amount)}
      </span>
      <span className={styles.go} aria-hidden>{onOpen && <FiChevronRight />}</span>
    </>
  );
  return onOpen ? (
    <button type="button" className={`${className} ${styles.press}`} onClick={onOpen} disabled={busy("investmentContributions", contribution.id)}>
      {parts}
    </button>
  ) : (
    <div className={className}>{parts}</div>
  );
}

export function HistoryModal({ goal, onClose, formatCurrency }: { goal: InvestmentGoalWithStats; onClose: () => void; formatCurrency: (n: number) => string }) {
  const { t } = useTranslation();
  const [activeTab, setActiveTab] = useState<HistoryTab>("all");
  const contributionsQuery = useContributions(goal.id);
  const { data: contributions = [] } = contributionsQuery;
  // Never «no deposits» before they have come: the skeleton for a few seconds, then a quiet line (`usePageLoad`).
  const load = usePageLoad(noAnswerYet(contributionsQuery));
  const isLoading = load !== "ready";
  const [openedId, setOpenedId] = useState<string | null>(null);
  const opened = contributions.find((c) => c.id === openedId);

  const sorted = [...contributions].sort((a, b) => toDate(b.date)!.getTime() - toDate(a.date)!.getTime());
  const deposits = sorted.filter((c) => c.contributionType === "deposit");
  const withdrawals = sorted.filter((c) => c.contributionType === "withdrawal");

  const counts: Record<HistoryTab, number> = { all: sorted.length, deposits: deposits.length, withdrawals: withdrawals.length };
  const filtered = activeTab === "deposits" ? deposits : activeTab === "withdrawals" ? withdrawals : sorted;

  // One window at a time: a deposit's own takes the history's place, and gives it back.
  if (opened) return <DepositWindow deposit={opened} goal={goal} all={contributions} onClose={() => setOpenedId(null)} />;

  return (
    <Modal isOpen toggle={onClose} centered size="md">
      <ModalHeader toggle={onClose}>
        {i18n.t("investments.historyTitle", { icon: goal.icon ?? "", name: goal.name })}
      </ModalHeader>
      <ModalBody style={{ padding: 0 }}>
        <HistorySummaryBar totalDeposited={goal.totalDeposited} totalWithdrawn={goal.totalWithdrawn} totalSaved={goal.totalSaved} totalGain={goal.totalGain} formatCurrency={formatCurrency} />
        <HistoryTabBar active={activeTab} counts={counts} onChange={setActiveTab} />

        {load === "loading" ? (
          <div style={{ padding: "var(--space-4)" }}>
            <SkeletonRows count={4} />
          </div>
        ) : load === "waiting" ? (
          <PageWaiting />
        ) : filtered.length === 0 ? (
          <p style={{ color: "var(--color-text-secondary)", textAlign: "center", padding: "var(--space-6) 0", fontSize: "var(--fs-text)", margin: 0 }}>
            {t(HISTORY_EMPTY_KEYS[activeTab])}
          </p>
        ) : (
          <div
            style={{
              maxHeight: 300,
              overflowY: "auto",
              background: `linear-gradient(var(--surface-raised) 30%, transparent), linear-gradient(transparent, var(--surface-raised) 70%) bottom, linear-gradient(color-mix(in srgb, var(--text) 5%, transparent), transparent), linear-gradient(transparent, color-mix(in srgb, var(--text) 5%, transparent)) bottom`,
              backgroundRepeat: "no-repeat",
              backgroundSize: "100% 20px, 100% 20px, 100% 7px, 100% 7px",
              backgroundAttachment: "local, local, scroll, scroll",
            }}
          >
            {filtered.map((c) => (
              <ContributionRow key={c.id} contribution={c} formatCurrency={formatCurrency} onOpen={c.contributionType === "deposit" ? () => setOpenedId(c.id) : undefined} />
            ))}
          </div>
        )}

        {!isLoading && filtered.length > 0 && (
          <p
            style={{
              fontSize: "var(--fs-caption)",
              color: "var(--color-text-secondary)",
              textAlign: "center",
              padding: "6px 0 var(--space-2)",
              margin: 0,
              borderTop: "0.5px solid var(--color-border-tertiary)",
            }}
          >
            {t("transactions.transactionCount", { count: filtered.length })}
          </p>
        )}
      </ModalBody>
    </Modal>
  );
}

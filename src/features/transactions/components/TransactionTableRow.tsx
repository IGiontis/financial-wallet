import { Badge } from "reactstrap";
import { useTranslation } from "react-i18next";
import { FiEdit2 } from "react-icons/fi";
import { ActionButton } from "../../../shared/buttons";
import { DeleteButton } from "../../../shared/components/DeleteButton";
import type { useOfflineGuard } from "../../../shared/hooks/useOfflineGuard";
import type { Category, Transaction } from "../../../shared/types/IndexTypes";
import { categoryLabel } from "../../../shared/utils/categories";
import { firestoreToDate, formatDay } from "../../../shared/utils/dates";
import { goalPaid, isDebtTransfer, isGoalWithdrawal } from "../../../shared/utils/moneyModel";
import { toneChip } from "../../../shared/utils/tone";
import { isFullyLocked, type RecordLock } from "../linkedRecords";
import { getAmountChipStyle, getGoalBadgeStyle, getInvestmentBadgeStyle, isMoneyIn, resolveCategory, tinted } from "../rowLook";

const PILL: React.CSSProperties = { display: "inline-block", padding: "2px 8px", borderRadius: "var(--radius-pill)", fontWeight: 600, fontSize: "var(--fs-caption)" };

interface TransactionTableRowProps {
  tx: Transaction;
  categories: Category[];
  formatCurrency: (n: number) => string;
  flash: string;
  lock: RecordLock | undefined;
  /** Half of a transfer whose other half is gone. */
  orphan: boolean;
  guard: ReturnType<typeof useOfflineGuard>;
  onView: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

/** One record as a row of the desktop's table: a press opens it, its own two buttons change or delete it. */
export function TransactionTableRow({ tx, categories, formatCurrency, flash, lock, orphan, guard, onView, onEdit, onDelete }: TransactionTableRowProps) {
  const { t, i18n } = useTranslation();
  const cat = resolveCategory(tx, categories);
  const isPositive = isMoneyIn(tx);
  // Half of a linked set: a goal's or a loan's record can't be touched here; a transfer goes as its pair; a covered expense
  // keeps its payee and notes editable and is deleted only with its debt.
  const noEdit = isFullyLocked(lock) || orphan;
  const noDelete = noEdit || lock?.kind === "covered";
  const why = lock?.kind === "covered" ? t("transactions.lockFromDebts") : lock?.kind === "debt" ? t("transactions.debtLocked") : lock?.kind === "business" ? t("transactions.businessLocked") : undefined;

  return (
    <tr className={flash} style={{ cursor: "pointer" }} onClick={onView}>
      <td className="ps-3" style={{ fontSize: "var(--fs-text)", color: "var(--color-text-secondary)" }}>
        {formatDay(firestoreToDate(tx.date), i18n.resolvedLanguage ?? "en")}
      </td>
      {/* On a laptop the category sits under the payee: five columns did not fit beside the dates, and the amounts were cut off. */}
      <td style={{ fontWeight: 500 }}>
        {tx.description}
        <span className="d-block d-xl-none small fw-normal text-body-secondary">
          {cat?.icon} {categoryLabel(cat?.name, t) || "—"}
        </span>
        {goalPaid(tx) > 0 && (
          <span className="d-inline-block mt-1" style={{ ...getGoalBadgeStyle("deposit"), padding: "2px 8px", borderRadius: "var(--radius-pill)", fontWeight: 600 }}>
            {t("transactions.fromGoalNamed", { name: tx.fromGoalName })}
          </span>
        )}
      </td>
      <td className="d-none d-xl-table-cell">
        <Badge color="light" className="text-dark">
          {cat?.icon} {categoryLabel(cat?.name, t) || "—"}
        </Badge>
      </td>
      <td className="text-end">
        <span
          style={{
            display: "inline-block",
            padding: "3px 10px",
            borderRadius: "var(--radius-pill)",
            fontSize: "var(--fs-text)",
            fontWeight: 500,
            ...getAmountChipStyle(tx),
            whiteSpace: "nowrap",
          }}
        >
          {tx.transferId || isGoalWithdrawal(tx) ? "" : isPositive ? "+" : "−"}
          {formatCurrency(tx.amount)}
        </span>
      </td>
      <td className="text-end pe-3 d-none d-xl-table-cell">
        <div className="d-flex justify-content-end gap-2 align-items-center" onClick={(e) => e.stopPropagation()}>
          {tx.transferId && (
            <span style={{ ...PILL, ...tinted("--color-text-secondary") }}>{t("transactions.transfer.badge")}</span>
          )}
          {!tx.transferId && !tx.isInvestmentTransaction && !tx.isGoalTransaction && (
            <span style={{ ...PILL, ...toneChip(tx.type === "income" ? "income" : "expense") }}>
              {isDebtTransfer(tx) ? t("transactions.loanMove") : tx.type === "income" ? t("transactions.income") : t("transactions.expense")}
            </span>
          )}
          {tx.isGoalTransaction && (
            <span style={{ ...PILL, ...getGoalBadgeStyle(tx.contributionType) }}>
              {tx.contributionType === "withdrawal" ? t("transactions.withdrawal") : t("transactions.deposit")}
            </span>
          )}
          {tx.isInvestmentTransaction && !tx.isGoalTransaction && (
            <span style={{ ...PILL, ...getInvestmentBadgeStyle(tx.contributionType) }}>
              {tx.contributionType === "withdrawal" ? t("transactions.withdrawal") : t("transactions.deposit")}
            </span>
          )}
          <ActionButton
            size="sm"
            intent="plain"
            disabled={noEdit}
            style={{ padding: "2px 8px", opacity: noEdit ? 0.35 : 1, cursor: noEdit ? "not-allowed" : "pointer" }}
            onClick={noEdit ? undefined : onEdit}
            title={orphan ? t("transactions.transfer.orphan") : lock?.kind === "transfer" ? t("transactions.lockTransferRow") : (why ?? t("common.edit"))}
          >
            <FiEdit2 size={13} />
          </ActionButton>
          {tx.transferId ? (
            // Asks first, as the transfer's own sheet does, and takes both halves.
            <DeleteButton iconOnly size="sm" what={tx.description} question={orphan ? undefined : t("transactions.transfer.deleteAsk", { name: tx.description })} disabled={guard.locked} title={guard.reason ?? t("transactions.lockTransferRow")} onClick={onDelete} />
          ) : (
            <DeleteButton opensConfirm iconOnly size="sm" disabled={noDelete} title={why} onClick={onDelete} />
          )}
        </div>
      </td>
    </tr>
  );
}

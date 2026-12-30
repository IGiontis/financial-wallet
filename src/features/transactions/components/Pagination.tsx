import { ActionButton } from "../../../shared/buttons";
import { useTranslation } from "react-i18next";

export function Pagination({
  currentPage,
  totalPages,
  totalItems,
  pageSize,
  onPageChange,
}: {
  currentPage: number;
  totalPages: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (page: number) => void;
}) {
  const { t } = useTranslation();
  if (totalPages <= 1) return null;
  const from = (currentPage - 1) * pageSize + 1;
  const to = Math.min(currentPage * pageSize, totalItems);
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "10px 16px",
        borderTop: "1px solid var(--color-border-tertiary)",
        fontSize: "var(--fs-text)",
        color: "var(--color-text-secondary)",
        flex: "0 0 auto",
      }}
    >
      <span>{t("transactions.paginationRange", { from, to, total: totalItems })}</span>
      <div style={{ display: "flex", gap: 4 }}>
        <ActionButton size="sm" intent="plain" disabled={currentPage === 1} onClick={() => onPageChange(currentPage - 1)} style={{ padding: "2px 10px", fontSize: "var(--fs-text)" }}>
          {t("common.prev")}
        </ActionButton>
        <span style={{ display: "flex", alignItems: "center", padding: "0 8px", fontSize: "var(--fs-text)", fontWeight: 500, color: "var(--color-text-primary)" }}>
          {currentPage} / {totalPages}
        </span>
        <ActionButton size="sm" intent="plain" disabled={currentPage === totalPages} onClick={() => onPageChange(currentPage + 1)} style={{ padding: "2px 10px", fontSize: "var(--fs-text)" }}>
          {t("common.next")}
        </ActionButton>
      </div>
    </div>
  );
}

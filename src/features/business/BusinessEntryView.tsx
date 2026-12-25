import { Modal, ModalBody, ModalFooter, ModalHeader } from "reactstrap";
import { ActionButton } from "../../shared/buttons";
import { DialogFooter } from "../../shared/components/DialogFooter";
import { useTranslation } from "react-i18next";
import { FiEdit2 } from "react-icons/fi";
import { DeleteButton } from "../../shared/components/DeleteButton";
import { useOfflineGuard } from "../../shared/hooks/useOfflineGuard";
import { useRunOnce } from "../../shared/hooks/useRunOnce";
import { BUSINESS_CATEGORY_ID, VIRTUAL_CATEGORIES, categoryLabel } from "../../shared/utils/categories";
import { firestoreToDate, formatRecordDay } from "../../shared/utils/dates";
import { useTransactions } from "../transactions/hooks/useTransactions";
import { useAccountList } from "../accounts/useMoneyAccounts";
import { storedCardName } from "../accounts/accountsUtils";
import type { Business, BusinessEntry } from "../../shared/types/IndexTypes";
import { closingFigures, personalMove } from "./businessSummary";
import { businessOf, expenseName, lineName, profitSide, signed } from "./businessFormat";
import { CheckLines } from "../../shared/components/FormCheck";

/** A closing's personal record, as it is named in a view or a question: what it did, where, and as what. */
function usePersonalSide(entry: BusinessEntry) {
  const { t } = useTranslation();
  const accounts = useAccountList();
  const { data: transactions } = useTransactions();
  const record = transactions?.find((tx) => tx.id === entry.linkedTransactionId);
  const accountId = record?.accountId ?? entry.accountId;
  const category = VIRTUAL_CATEGORIES[BUSINESS_CATEGORY_ID];
  return {
    move: personalMove(closingFigures(entry).profit),
    place: storedCardName(accountId, accounts, t) ?? t("business.mainAccount"),
    category: `${category.icon} ${categoryLabel(category.name, t)}`,
    description: record?.description,
  };
}

/**
 * A closing, to read: its business, every income and expense line, the
 * profit, and what it did to the owner's own money. Changing it is a step from
 * here («Επεξεργασία»).
 */
export function BusinessEntryView({
  entry,
  businesses,
  formatCurrency,
  onClose,
  onEdit,
  onDelete,
}: {
  entry: BusinessEntry;
  businesses: readonly Business[];
  formatCurrency: (n: number) => string;
  onClose: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage ?? "en";
  const deleteGuard = useOfflineGuard("delete");
  const personal = usePersonalSide(entry);
  const business = businessOf(businesses, entry.businessId);
  const f = closingFigures(entry);
  const gone = t("business.lineGone");
  return (
    <Modal isOpen toggle={onClose} centered scrollable>
      <ModalHeader toggle={onClose}>
        {business?.name ?? t("business.unknownBusiness")} · {formatRecordDay(firestoreToDate(entry.date), lang)}
      </ModalHeader>
      <ModalBody>
        <div className="d-grid gap-3">
          <CheckLines
            title={t("business.incomeLines")}
            lines={[
              ...(entry.incomes ?? []).map((line) => ({ label: lineName(business, line.lineId, gone), value: signed(line.amount, formatCurrency, "+") })),
              { label: t("business.turnover"), value: signed(f.turnover, formatCurrency, "+"), total: true },
            ]}
          />
          <CheckLines
            title={t("business.expenseLines")}
            lines={[
              ...(entry.expenses ?? []).map((line) => ({
                label: [expenseName(business, line, gone), line.lineId ? "" : t("business.oneOffTag"), line.note].filter(Boolean).join(" · "),
                value: signed(line.amount, formatCurrency, "−"),
              })),
              { label: t("business.expenses"), value: signed(f.expenses, formatCurrency, "−"), total: true },
            ]}
          />
          <CheckLines
            lines={[
              { label: t(profitSide(f.profit) === "expense" ? "business.loss" : "business.profit"), value: signed(f.profit, formatCurrency), total: true, tone: profitSide(f.profit) },
              ...(entry.notes ? [{ label: t("common.notes"), value: entry.notes }] : []),
            ]}
          />
          <CheckLines
            title={t("business.sidePersonal")}
            lines={
              personal.move
                ? [
                    {
                      label: t(personal.move.type === "income" ? "business.moneyIn" : "business.moneyOut"),
                      value: `${signed(personal.move.amount, formatCurrency, personal.move.type === "income" ? "+" : "−")} · ${personal.place}`,
                      tone: personal.move.type,
                    },
                    { label: t("common.category"), value: personal.category },
                    ...(personal.description ? [{ label: t("business.recordName"), value: personal.description }] : []),
                  ]
                : [{ label: t("business.moneyIn"), value: t("business.nothingMoves") }]
            }
          />
        </div>
      </ModalBody>
      <DialogFooter remove={<DeleteButton opensConfirm onClick={onDelete} disabled={deleteGuard.locked} title={deleteGuard.reason} />}>
        <ActionButton intent="confirm" onClick={onEdit}>
          <FiEdit2 size={14} className="me-1" aria-hidden />
          {t("common.edit")}
        </ActionButton>
      </DialogFooter>
    </Modal>
  );
}

/**
 * «Διαγραφή;» for a closing — and, plainly, that its record in the owner's
 * own money goes with it: how much, which card.
 */
export function BusinessDeleteModal({ entry, businessName, formatCurrency, busy, onConfirm, onClose }: { entry: BusinessEntry; businessName: string; formatCurrency: (n: number) => string; busy: boolean; onConfirm: () => void | Promise<unknown>; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const deleteGuard = useOfflineGuard("delete");
  // Runs once; nothing here closes or presses again until the delete answers.
  const [run, running] = useRunOnce();
  const working = running || busy;
  const close = () => {
    if (!working) onClose();
  };

  const personal = usePersonalSide(entry);
  const day = formatRecordDay(firestoreToDate(entry.date), i18n.resolvedLanguage ?? "en");
  const linked = !!entry.linkedTransactionId && !!personal.move;
  return (
    <Modal isOpen toggle={close} backdrop={working ? "static" : true} keyboard={!working} centered size="sm" zIndex={1080}>
      <ModalHeader toggle={working ? undefined : close}>{t("common.deleteConfirmTitle")}</ModalHeader>
      <ModalBody style={{ fontSize: "var(--fs-lead)" }}>
        <p className={linked ? undefined : "mb-0"}>{t("business.deleteClosing", { day, name: businessName })}</p>
        {linked && <p className="mb-0">{t(personal.move!.type === "income" ? "business.deleteClosingIncome" : "business.deleteClosingExpense", { amount: formatCurrency(personal.move!.amount), place: personal.place })}</p>}
        <p className="small text-body-secondary mt-2 mb-0">{t("business.cannotUndo")}</p>
      </ModalBody>
      <ModalFooter>
        <ActionButton intent="cancel" onClick={close} disabled={working}>
          {t("common.cancel")}
        </ActionButton>
        <ActionButton intent="destroy" onClick={() => void run(onConfirm)} disabled={working || deleteGuard.locked} title={deleteGuard.reason} aria-busy={working || undefined}>
          {working ? t("common.deleting") : linked ? t("business.deleteBoth") : t("common.delete")}
        </ActionButton>
      </ModalFooter>
    </Modal>
  );
}

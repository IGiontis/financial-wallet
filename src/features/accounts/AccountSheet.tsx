import { Modal, ModalBody, ModalHeader } from "reactstrap";
import { ActionButton } from "../../shared/buttons";
import { DialogFooter } from "../../shared/components/DialogFooter";
import { useTranslation } from "react-i18next";
import { FiEdit2 } from "react-icons/fi";

import { firestoreToDate, type DateFormat } from "../../shared/utils/dates";
import { isAfterReading } from "../../shared/utils/balance";
import type { Transaction } from "../../shared/types/IndexTypes";
import { BankCard } from "./BankCard";
import type { CardColor } from "./accountTones";
import { realDelta, type MoneyAccount } from "./accountsUtils";
import { oneRowPerMove } from "../transactions/transfers";
import styles from "./css/AccountsPage.module.css";
import { DeleteButton } from "../../shared/components/DeleteButton";
import { round2 } from "../../shared/utils/rounding";
import { RollingFigure } from "../../shared/motion/RollingFigure";

const SHOWN = 25;

/** One card, opened: what it holds, what it held at the last reading, and its records, with the reading marked where it falls. */
export default function AccountSheet({
  account,
  finish,
  holds,
  isMain,
  readAt,
  readAmount,
  movements,
  formatCurrency,
  dateFmt,
  onEdit,
  onDelete,
  deleteLocked,
  onClose,
}: {
  account: MoneyAccount;
  finish: CardColor | "cash";
  holds: number;
  isMain: boolean;
  readAt?: Date;
  readAmount?: number;
  /** The records that count against this account, any order. */
  movements: Transaction[];
  formatCurrency: (n: number) => string;
  dateFmt: DateFormat;
  onEdit: () => void;
  onDelete: () => void;
  deleteLocked: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  // Money a goal spent is one row with its expense (`oneRowPerMove`), by what both did to this card (`realDelta`).
  const withRow = new Map<string, number>();
  for (const tx of movements) {
    if (tx.paidExpenseId) withRow.set(tx.paidExpenseId, (withRow.get(tx.paidExpenseId) ?? 0) + realDelta(tx));
  }
  const signed = (tx: Transaction) => round2(realDelta(tx) + (withRow.get(tx.id) ?? 0));
  const sorted = oneRowPerMove(movements, { onCard: true }).sort((a, b) => firestoreToDate(b.date).getTime() - firestoreToDate(a.date).getTime() || firestoreToDate(b.createdAt).getTime() - firestoreToDate(a.createdAt).getTime());
  const shown = sorted.slice(0, SHOWN);
  const since = readAt ? sorted.filter((tx) => isAfterReading(tx, readAt)) : [];
  const sinceNet = round2(since.reduce((sum, tx) => sum + signed(tx), 0));

  // Where the reading falls in the list: after the last record newer than it.
  const markerAt = readAt ? shown.findIndex((tx) => !isAfterReading(tx, readAt)) : -1;
  const marker = readAt && readAmount !== undefined && (
    <div className={styles.readingMark} key="reading">
      <span>{t("accounts.readingMark", { date: dateFmt.format(readAt) })}</span>
      <span className="fw-semibold"><RollingFigure>{formatCurrency(readAmount)}</RollingFigure></span>
    </div>
  );

  return (
    <Modal isOpen toggle={onClose} centered scrollable>
      <ModalHeader toggle={onClose}>{account.name}</ModalHeader>
      <ModalBody>
        <div style={{ maxWidth: 240 }} className="mx-auto mb-3">
          <BankCard name={account.name} kind={account.kind} finish={finish} amount={formatCurrency(holds)} />
        </div>

        <dl className={styles.sum} style={{ borderTop: 0, paddingTop: 0 }}>
          <div>
            <dt>{t("accounts.holdsNowLabel")}</dt>
            <dd><RollingFigure>{formatCurrency(holds)}</RollingFigure></dd>
          </div>
          {readAt && readAmount !== undefined && (
            <div>
              <dt>{t("accounts.atReading", { date: dateFmt.format(readAt) })}</dt>
              <dd><RollingFigure>{formatCurrency(readAmount)}</RollingFigure></dd>
            </div>
          )}
          {readAt && (
            <div>
              <dt>{t("accounts.movedSince", { count: since.length })}</dt>
              <dd style={{ color: sinceNet < 0 ? "var(--color-expense-text)" : sinceNet > 0 ? "var(--color-income-text)" : undefined }}>
                {sinceNet === 0 ? formatCurrency(0) : `${sinceNet > 0 ? "+" : "−"}${formatCurrency(Math.abs(sinceNet))}`}
              </dd>
            </div>
          )}
        </dl>

        <div className="small fw-semibold text-body-secondary mt-3 mb-1">{t("accounts.movementsTitle")}</div>
        {isMain && <p className="small text-body-secondary mb-2">{t("accounts.movementsMainHint")}</p>}
        {shown.length === 0 ? (
          <>
            {marker}
            <p className="small text-body-secondary mb-0">{t("accounts.noMovements")}</p>
          </>
        ) : (
          <div>
            {shown.map((tx, i) => (
              <div key={tx.id}>
                {i === markerAt && marker}
                <div className={styles.history}>
                  <span style={{ minWidth: 0 }}>
                    <span className="d-block text-truncate">{tx.description}</span>
                    <span className={styles.when}>{dateFmt.format(firestoreToDate(tx.date))}</span>
                  </span>
                  <span className="fw-semibold text-nowrap" style={{ fontVariantNumeric: "tabular-nums", color: signed(tx) > 0 ? "var(--color-income-text)" : undefined }}>
                    {signed(tx) > 0 ? "+" : signed(tx) < 0 ? "−" : ""}
                    {formatCurrency(Math.abs(signed(tx) || tx.amount))}
                  </span>
                </div>
              </div>
            ))}
            {markerAt === -1 && marker}
            {sorted.length > SHOWN && <p className="small text-body-secondary mt-2 mb-0">{t("accounts.moreMovements", { count: sorted.length - SHOWN })}</p>}
          </div>
        )}
      </ModalBody>
      <DialogFooter remove={<DeleteButton opensConfirm onClick={onDelete} disabled={deleteLocked} />}>
        <ActionButton intent="confirm" onClick={onEdit}>
          <FiEdit2 size={15} className="me-1" aria-hidden />
          {t("accounts.edit")}
        </ActionButton>
      </DialogFooter>
    </Modal>
  );
}

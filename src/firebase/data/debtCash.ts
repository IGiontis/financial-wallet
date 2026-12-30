import { doc, serverTimestamp, writeBatch } from "../firestoreApi";
import { db } from "../config";
import { writtenNow } from "../writtenNow";
import { commitLogged } from "../syncList";
import { refuseFutureDates } from "../../shared/utils/dates";
import { cleanDocument } from "../../shared/utils/cleanText";
import type { CreateDebtDTO, CreateDebtPaymentDTO, CreateTransactionDTO } from "../../shared/types/IndexTypes";
import type { DebtCashRecord } from "../../features/debts/debtCash";
import type { TransferRecord } from "../../features/transactions/transfers";
import { allStillThere, readIfThere } from "./writes";

/** The transactions a save of a debt moves (`debtCashRecords`): those it adds or changes, and the written ones that go. */
export interface DebtCash {
  userId: string;
  debtId: string;
  records: DebtCashRecord[];
  gone: string[];
  /** All the debt's money as the save leaves it. */
  all: DebtCashRecord[];
  /** Set by the save when `gone` could not be deleted: the save stands, and they are still to go. */
  left?: boolean;
}

/** In a batch that must not land without this document: the rules refuse the update of a missing one, and the whole batch with it. */
export const onlyWith = (batch: ReturnType<typeof writeBatch>, name: "debts" | "debtPayments", id: string) => void batch.update(doc(db, name, id), { updatedAt: serverTimestamp() });

export const putDebtCash = (batch: ReturnType<typeof writeBatch>, userId: string, records: DebtCashRecord[]) => {
  for (const { id, ...record } of records) {
    batch.set(doc(db, "transactions", id), { ...cleanDocument({ ...record, userId }), updatedAt: serverTimestamp() });
  }
};

/**
 * A batch of a debt's money that deletes `gone` too. Refused, one of them may be gone already: the server is asked, and it goes
 * again with what is still there.
 */
export const commitDebtCash = async (userId: string, put: (batch: ReturnType<typeof writeBatch>) => void, gone: string[], written: string[] = []) => {
  const commit = (ids: string[]) =>
    commitLogged(
      userId,
      (batch) => {
        put(batch);
        for (const id of ids) batch.delete(doc(db, "transactions", id));
      },
      // The ids are fixed, so one deleted earlier can be written again now.
      { transactions: written },
    );
  try {
    await commit(gone);
  } catch (err) {
    const there = (err as { code?: string })?.code === "permission-denied" ? await allStillThere("transactions", gone) : gone;
    if (there.length === gone.length) throw err;
    if (there.length + written.length > 0) await commit(there);
  }
};

/**
 * A debt's own write with the money it moves on the cards (`cash`), all or none: the app closed in between, neither would be
 * there without the other. The records it takes away go in a second batch, queued with the first: one of them may be gone
 * already, and that refusal must not take the save with it. With no `cash` the caller writes the money after (`syncDebtCash`).
 * `paymentId`: the repayment the save corrects, without which neither batch may land.
 */
export const commitWithDebtCash = async (write: (batch: ReturnType<typeof writeBatch>) => void, cash?: DebtCash, paymentId?: string) => {
  if (!cash) {
    const batch = writeBatch(db);
    write(batch);
    await batch.commit();
    return;
  }
  const { userId, debtId, records, gone } = cash;
  const saved = commitDebtCash(
    userId,
    (batch) => {
      write(batch);
      putDebtCash(batch, userId, records);
    },
    [],
    records.map((r) => r.id),
  );
  // Only while the debt is there: one deleted on another device may have left its money on purpose (`debtKept`). The save stands
  // without this, and what is `left` is tried again after it (`useDebtRefresh`).
  const clear = (batch: ReturnType<typeof writeBatch>) => {
    onlyWith(batch, "debts", debtId);
    if (paymentId) onlyWith(batch, "debtPayments", paymentId);
  };
  const cleared = gone.length > 0 && commitDebtCash(userId, clear, gone).catch(() => void (cash.left = true));
  await saved;
  await cleared;
};

/**
 * Makes the transactions a debt writes match what it should write (`debtCashRecords`). Fixed ids, so writes only: the wanted
 * ones set again whole, and of the rest only the ones that exist deleted (`commitDebtCash`).
 */
export const syncDebtCash = async (
  userId: string,
  records: DebtCashRecord[],
  remove: string[],
  /**
   * Of `remove`, the ones that actually exist: the only ones deleted and told to other devices. Most of `remove` was never
   * written (a repayment with no interest has no interest record). Not known: asked of the server, one read each.
   */
  existed?: string[],
) => {
  const there = existed ?? (await Promise.all(remove.map(async (id) => ((await readIfThere("transactions", id)) ? [id] : [])))).flat();
  const gone = there.filter((id) => remove.includes(id));
  if (records.length === 0 && gone.length === 0) return;
  // Apart, so a delete that is refused and tried again never sends amounts a later save has changed.
  await Promise.all([
    records.length > 0 && commitDebtCash(userId, (batch) => putDebtCash(batch, userId, records), [], records.map((r) => r.id)),
    gone.length > 0 && commitDebtCash(userId, () => {}, gone),
  ]);
};

// See `features/accounts/gapRecords`.

/**
 * Writes every record of one account's difference, or every repayment of one payment over many debts (`payManyWrites`), in
 * one batch, all or none. Each is the document its own form would write; a debt's money is written here, not by its later
 * sync. A repayment of a debt deleted on another device refuses them all (`onlyWith`).
 */
export const saveGapRecords = async (
  userId: string,
  writes: {
    transactions: { id: string; data: CreateTransactionDTO }[];
    transfers: TransferRecord[];
    debts: { id: string; data: CreateDebtDTO & { inReading?: boolean } }[];
    payments: { id: string; data: CreateDebtPaymentDTO & { inReading?: boolean } }[];
    debtCash: DebtCashRecord[];
  },
) => {
  // Records of a difference already in the bank: today or earlier.
  refuseFutureDates([...writes.transactions.map((r) => r.data.date), ...writes.transfers.map((r) => r.date), ...writes.debts.map((r) => r.data.date), ...writes.payments.map((r) => r.data.date)]);
  const batch = writeBatch(db);
  for (const { id, data } of writes.transactions) {
    batch.set(doc(db, "transactions", id), { ...cleanDocument({ ...data, userId }), createdAt: writtenNow(), updatedAt: serverTimestamp() });
  }
  for (const { id, ...record } of writes.transfers) {
    batch.set(doc(db, "transactions", id), { ...cleanDocument({ ...record, userId }), createdAt: writtenNow(), updatedAt: serverTimestamp() });
  }
  for (const { id, data } of writes.debts) {
    batch.set(doc(db, "debts", id), { ...cleanDocument({ ...data, userId }), createdAt: writtenNow(), updatedAt: serverTimestamp() });
  }
  for (const { id, data } of writes.payments) {
    batch.set(doc(db, "debtPayments", id), { ...cleanDocument({ ...data, userId }), createdAt: writtenNow(), updatedAt: serverTimestamp() });
  }
  const created = new Set(writes.debts.map(({ id }) => id));
  for (const debtId of new Set(writes.payments.map(({ data }) => data.debtId))) if (!created.has(debtId)) onlyWith(batch, "debts", debtId);
  putDebtCash(batch, userId, writes.debtCash);
  await batch.commit();
};

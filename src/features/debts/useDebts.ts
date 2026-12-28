import { useEffect, useMemo, useRef } from "react";
import { useIsMutating, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { sameAsStored } from "../../shared/utils/sameValues";
import { sameCall, useOnceMutation } from "../../shared/hooks/useOnceMutation";
import { toast } from "react-toastify";
import i18n from "../../i18n";
import { useAuth } from "../../shared/hooks/useAuth";
import {
  createDebt,
  createDebtPayment,
  deleteClosedDebts,
  deleteDebt,
  deleteDebtPayment,
  editCoveredDebt,
  editDebt,
  getDebtPayments,
  getDebts,
  newDocId,
  syncDebtCash,
  updateDebt,
  updateDebtPayment,
  type DebtCash,
} from "../../firebase/firestore";
import { setTransactionFields, transactionKeys } from "../transactions/hooks/useTransactions";
import { investmentKeys } from "../budget/useInvestments";
import { isEmptyEdit, type CoveredEdit } from "../budget/coveredLink";
import { changedCash, debtCashDrift, debtCashRecords, repaymentCashIds, type DebtCashRecord } from "./debtCash";
import { confirmList, editList, idsFor, mergeFields, removeWhere, restoreList, withoutUndefined, type ListSnapshot } from "../../lib/listCache";
import { computeDebtStatus, debtEdit, debtFields } from "./debtsUtils";
import type { CreateDebtDTO, CreateDebtPaymentDTO, Debt, DebtPayment, DebtWithStatus, InvestmentContribution, Transaction, UpdateDebtDTO } from "../../shared/types/IndexTypes";

export const debtKeys = {
  all: (userId: string) => ["debts", userId] as const,
};

/**
 * Whether the server holds a money record, where the screen says otherwise: a save edits the list before its write, so the list
 * alone does not tell which records may be deleted. One map for every hook of the same client.
 */
const onServerOf = new WeakMap<QueryClient, Map<string, boolean>>();
const onServerFor = (queryClient: QueryClient) => {
  const held = onServerOf.get(queryClient) ?? new Map<string, boolean>();
  onServerOf.set(queryClient, held);
  return held;
};

/** The money a save's debt moves, worked out when it goes on screen and written with it: by the save's variables. */
const cashOf = new WeakMap<object, DebtCash>();

/** Loans and their repayments in one query: a loan without its repayments has no balance. */
export function useDebts() {
  const { currentUser } = useAuth();
  const userId = currentUser?.uid ?? "";

  const query = useQuery<DebtWithStatus[]>({
    queryKey: debtKeys.all(userId),
    enabled: !!userId,
    queryFn: async () => {
      const [debts, payments] = await Promise.all([getDebts(userId), getDebtPayments(userId)]);
      return debts.map((debt) => computeDebtStatus(debt, payments));
    },
  });

  return query;
}

/**
 * A save takes the money its debt moves along in its own batch (`cashFor`). This ends every write here: the debts are refreshed,
 * and the money is written again only if the debt, as the server now holds it, says something else (`debtCashRecords`), on screen
 * in place — re-reading the list would cost every record again. A failure here is said, not thrown: the debt is already saved,
 * and thrown it would be saved twice. `useHealDebtCash` puts the money right later.
 */
export function useDebtRefresh() {
  const { currentUser } = useAuth();
  const queryClient = useQueryClient();
  const userId = currentUser?.uid ?? "";

  return useMemo(() => {
    const key = transactionKeys.all(userId);
    const onServer = onServerFor(queryClient);
    /** Of these ids, the ones this device knows the server holds; undefined when the list is not loaded (`syncDebtCash` asks). */
    const existing = (ids: string[]) => {
      const rows = queryClient.getQueryData<Transaction[]>(key);
      return rows && ids.filter((id) => onServer.get(id) ?? rows.some((row) => row.id === id));
    };
    /** The written records in, the removed ones out — the list as the server now holds it. */
    const patchTransactions = (records: DebtCashRecord[], removed: string[]) => {
      const gone = new Set(removed);
      const written = new Map(records.map((record) => [record.id, { ...record, userId, updatedAt: new Date() } as unknown as Transaction]));
      confirmList<Transaction>(queryClient, key, (rows) => [...rows.filter((row) => !gone.has(row.id) && !written.has(row.id)), ...written.values()]);
    };
    /** The money's write failed after the debt's own succeeded: said, not thrown. */
    const moneyLater = (error: unknown) => {
      console.error("debt money not written", error);
      void queryClient.invalidateQueries({ queryKey: debtKeys.all(userId) });
      // What the server really holds, so the next visit to «Χρέη» finds what to put right.
      void queryClient.invalidateQueries({ queryKey: key });
      toast.warning(i18n.t("debts.moneyLater"));
    };
    const write = async (records: DebtCashRecord[], removing: string[]) => {
      const gone = existing(removing);
      // Named once: a second delete of the same record would be refused, and its whole batch with it.
      for (const id of [...removing, ...records.map((record) => record.id)]) onServer.delete(id);
      await syncDebtCash(userId, records, removing, gone);
      patchTransactions(records, removing);
    };
    /**
     * The save on screen before the server has it (`saveWithoutWaiting`): the debts list edited, and the money the debt moves put in
     * the transaction list as the save (`vars`) will write it. Both lists come back for `undo` if the write is refused.
     */
    const preview = async (vars: object, edit: (debts: DebtWithStatus[]) => DebtWithStatus[], debtId: string): Promise<DebtPreview> => {
      const before = storedDebt(queryClient, userId, debtId);
      const debts = await editList<DebtWithStatus>(queryClient, debtKeys.all(userId), edit);
      const debt = storedDebt(queryClient, userId, debtId);
      if (!debt) return { debts };
      const { records: all, remove } = debtCashRecords(debt);
      // Only what the save writes goes on screen: a record that had drifted must still be seen by `heal`.
      const records = changedCash(all, before ? debtCashRecords(before).records : []);
      const gone = new Set(remove);
      const written = new Map(records.map((record) => [record.id, { ...record, userId, updatedAt: new Date() } as unknown as Transaction]));
      const rows = queryClient.getQueryData<Transaction[]>(key);
      const shownNow = new Set(rows?.map((row) => row.id));
      // What this edit takes off the list, and what it puts there: the server is still as it was.
      const changes = rows ? [...remove.filter((id) => shownNow.has(id)), ...records.map((r) => r.id).filter((id) => !shownNow.has(id))] : [];
      const noted = changes.filter((id) => !onServer.has(id));
      for (const id of noted) onServer.set(id, shownNow.has(id));
      // The transactions not loaded: what is there to delete is not known, and the money follows the save (`sync`).
      const existed = existing(remove);
      if (existed) cashOf.set(vars, { userId, debtId, records, gone: existed, all });
      const transactions = await editList<Transaction>(queryClient, key, (rows) => [...rows.filter((row) => !gone.has(row.id) && !written.has(row.id)), ...written.values()]);
      return { debts, transactions, noted: [...noted, ...records.map((r) => r.id), ...(existed ?? [])] };
    };
    /** The money to write with a save. From here the server counts as holding it: this device's writes land in the order they are sent. */
    const cashFor = (vars: object) => {
      const cash = cashOf.get(vars);
      for (const record of cash?.records ?? []) onServer.set(record.id, true);
      for (const id of cash?.gone ?? []) onServer.set(id, false);
      return cash;
    };
    /** The money to write with the delete of a repayment: its own gone, the later interest worked out again. Unknown until both lists are loaded. */
    const cashWithout = (vars: { paymentId: string; debtId: string }) => {
      const debt = storedDebt(queryClient, userId, vars.debtId);
      if (!debt) return undefined;
      const { records, remove } = debtCashRecords(computeDebtStatus(debtFields(debt), debt.payments.filter((p) => p.id !== vars.paymentId)));
      const existed = existing([...remove, ...repaymentCashIds(vars.paymentId)]);
      if (existed) cashOf.set(vars, { userId, debtId: vars.debtId, records: changedCash(records, debtCashRecords(debt).records), gone: existed, all: records });
      return cashFor(vars);
    };
    /** That delete was refused: what the server holds is what the list says again. */
    const keptAfterAll = (vars: object) => {
      const cash = cashOf.get(vars);
      for (const id of cash ? [...cash.records.map((record) => record.id), ...cash.gone] : []) onServer.delete(id);
    };
    const undo = (shown: DebtPreview | undefined) => {
      for (const id of shown?.noted ?? []) onServer.delete(id);
      restoreList(queryClient, shown?.transactions);
      restoreList(queryClient, shown?.debts);
    };
    return {
      userId,
      preview,
      cashFor,
      cashWithout,
      keptAfterAll,
      undo,
      refresh: () => void queryClient.invalidateQueries({ queryKey: debtKeys.all(userId) }),
      /** Re-reads the debts, then writes this one's money, clearing `alsoRemove` with it — unless `cash`, written with the save, already says the same. */
      sync: async (debtId: string, { alsoRemove = [], cash }: { alsoRemove?: string[]; cash?: DebtCash } = {}) => {
        for (const id of cash ? [...cash.records.map((record) => record.id), ...cash.gone] : []) onServer.delete(id);
        try {
          const debts = await queryClient.fetchQuery<DebtWithStatus[]>({ queryKey: debtKeys.all(userId), staleTime: 0 });
          const debt = debts.find((d) => d.id === debtId);
          const { records, remove } = debt ? debtCashRecords(debt) : { records: [], remove: [] };
          if (!cash) {
            await write(records, [...remove, ...alsoRemove]);
            return;
          }
          // Money of a repayment that turned out not to be there: deleted elsewhere, or itself refused. With the whole debt gone none is
          // touched: whoever deleted it said whether its money stays.
          const wanted = new Set(records.map((record) => record.id));
          const orphans = debt ? cash.all.map((record) => record.id).filter((id) => !wanted.has(id)) : [];
          // Whether these are on the server is not known here: it is asked, one read each.
          const unsure = [...orphans, ...(cash.left ? cash.gone.filter((id) => !wanted.has(id)) : [])];
          const changed = changedCash(records, cash.all);
          await syncDebtCash(userId, changed, unsure);
          const written = new Set([...cash.records, ...changed].map((record) => record.id));
          patchTransactions(records.filter((record) => written.has(record.id)), [...remove, ...alsoRemove, ...orphans]);
        } catch (error) {
          moneyLater(error);
        }
      },
      /** Puts back whatever has drifted from what the debts say — see `debtCashDrift`. */
      heal: async (debts: DebtWithStatus[], transactions: Transaction[]) => {
        const { records, remove } = debtCashDrift(debts, transactions);
        if (records.length === 0 && remove.length === 0) return 0;
        await write(records, remove);
        return records.length + remove.length;
      },
    };
  }, [queryClient, userId]);
}

/** The lists as they were before a save was put on screen — see `preview`. */
export interface DebtPreview {
  debts: ListSnapshot<DebtWithStatus>;
  transactions?: ListSnapshot<Transaction>;
  /** The money records it noted in `onServerOf`. */
  noted?: string[];
}

/** Said whenever the debt's own write fails: nothing was saved, so trying again is right. */
const failed = (key: string) => () => toast.error(i18n.t(key));

/** One debt worked out again from new fields and/or payments; the others as they are. */
export const reworked = (debtId: string, change: (debt: Debt, payments: DebtPayment[]) => { debt: Debt; payments: DebtPayment[] }) => (rows: DebtWithStatus[]) =>
  rows.map((row) => {
    if (row.id !== debtId) return row;
    const next = change(debtFields(row), row.payments);
    return computeDebtStatus(next.debt, next.payments);
  });
/** `UpdateDebtDTO` laid over a debt as `updateDebt` writes it: `forgiven: null` takes it off. */
/** As `updateDebt` writes it: undefined left as stored, `null` (a forgiveness taken back, a note cleared) taken off. */
const updated = (debt: Debt, data: UpdateDebtDTO): Debt => mergeFields(debt, { ...data, updatedAt: new Date() });

/** One id per new debt / repayment, shared by the row on screen and the write — see `idsFor`. */
const debtIds = new WeakMap<CreateDebtDTO, string>();
const paymentIds = new WeakMap<CreateDebtPaymentDTO, string>();

export function useCreateDebt() {
  const { userId, sync, preview, cashFor, undo } = useDebtRefresh();
  const idOf = (data: CreateDebtDTO) => idsFor(debtIds, data, () => newDocId("debts"));
  return useOnceMutation<string, Error, CreateDebtDTO, DebtPreview>({
    onceBy: sameCall,
    mutationFn: (data) => createDebt(userId, data, idOf(data), cashFor(data)),
    onMutate: (data) => {
      const now = new Date();
      const debt = { ...withoutUndefined(data), id: idOf(data), userId, createdAt: now, updatedAt: now } as Debt;
      return preview(data, (rows) => [...rows.filter((row) => row.id !== debt.id), computeDebtStatus(debt, [])], debt.id);
    },
    onSuccess: (id, data) => sync(id, { cash: cashOf.get(data) }),
    onError: (_error, _data, shown) => {
      undo(shown);
      failed("debts.saveFailed")();
    },
  });
}

/** The debt as the cached list holds it — what «nothing changed» is checked against (no read). */
const storedDebt = (queryClient: QueryClient, userId: string, debtId: string) => queryClient.getQueryData<DebtWithStatus[]>(debtKeys.all(userId))?.find((d) => d.id === debtId);

/** On a debt or a repayment "" is the main account and absent is «no money moved», which `sameAsStored` reads as one. */
const sameCard = (stored: string | null | undefined, given: string | null | undefined) => (stored ?? undefined) === (given ?? undefined);

export function useUpdateDebt() {
  const queryClient = useQueryClient();
  const { userId, sync, preview, cashFor, undo } = useDebtRefresh();
  return useOnceMutation<void, Error, { debtId: string; data: UpdateDebtDTO }, DebtPreview>({
    onceBy: sameCall,
    // The debt as stored already says all of it: nothing is written. As
    // `updateDebt` writes it: undefined is left as stored, `forgiven: null` takes it off.
    unchangedWhen: ({ debtId, data }) => sameAsStored(storedDebt(queryClient, userId, debtId), withoutUndefined(data)),
    mutationFn: (vars) => updateDebt(vars.debtId, vars.data, cashFor(vars)),
    onMutate: (vars) => preview(vars, reworked(vars.debtId, (debt, payments) => ({ debt: updated(debt, vars.data), payments })), vars.debtId),
    onSuccess: (_, vars) => sync(vars.debtId, { cash: cashOf.get(vars) }),
    onError: (_error, _vars, shown) => {
      undo(shown);
      failed("debts.saveFailed")();
    },
  });
}

/**
 * The whole loan form saved over an existing loan (`editDebt`). A debt that paid part of a goal brings `covered`
 * (`coveredEdit`): its deposit and its expense are written in the same batch.
 */
export function useEditDebt() {
  const queryClient = useQueryClient();
  const { userId, sync, preview, cashFor, undo } = useDebtRefresh();
  return useOnceMutation<void, Error, { debtId: string; data: CreateDebtDTO; covered?: CoveredEdit; /** The debt's day as stored: kept, it may stay even if in the future (`refuseFutureDates`). Read by the form, before the screen is patched. */ storedDate?: Date }, DebtPreview & { contributions?: ListSnapshot<InvestmentContribution>; expense?: ListSnapshot<Transaction> }>({
    onceBy: sameCall,
    // The loan as stored already says all of it, and its goal's money has nothing to correct: nothing is written.
    // As `editDebt` writes it: the fields it sets, and the ones it takes off (which must be absent already).
    unchangedWhen: ({ debtId, data, covered }) => {
      if (covered && !isEmptyEdit(covered)) return false;
      const { set, clear } = debtEdit(data);
      const stored = storedDebt(queryClient, userId, debtId);
      return sameCard(stored?.accountId, data.accountId) && sameAsStored(stored, { ...set, ...Object.fromEntries(clear.map((field) => [field, undefined])) });
    },
    // On screen at once, as `editDebt` will write it: the form's fields set, the ones it now leaves empty taken off (`debtEdit`), a
    // goal's deposit and expense corrected with it. All put back if the write is refused.
    onMutate: async (vars) => {
      const { debtId, data, covered } = vars;
      const { set, clear } = debtEdit(data);
      const shown = await preview(
        vars,
        reworked(debtId, (debt, payments) => {
          const next = { ...debt, ...set, updatedAt: new Date() } as Record<string, unknown>;
          for (const field of clear) delete next[field];
          return { debt: next as unknown as Debt, payments };
        }),
        debtId,
      );
      if (!covered || isEmptyEdit(covered)) return shown;
      const now = new Date();
      const contribution = covered.contribution;
      const contributions = contribution
        ? await editList<InvestmentContribution>(queryClient, investmentKeys.contributions(userId), (rows) => rows.map((row) => (row.id === contribution.id ? { ...row, ...withoutUndefined(contribution.set), updatedAt: now } : row)))
        : undefined;
      const expense = covered.expense ? await editList(queryClient, transactionKeys.all(userId), setTransactionFields(covered.expense.id, covered.expense.set)) : undefined;
      return { ...shown, contributions, expense };
    },
    mutationFn: async (vars) => {
      const { debtId, data, covered, storedDate } = vars;
      if (!covered || isEmptyEdit(covered)) {
        await editDebt(debtId, data, storedDate, cashFor(vars));
        return;
      }
      const wrote = await editCoveredDebt(debtId, data, covered, storedDate, cashFor(vars));
      const now = new Date();
      if (wrote.contribution && covered.contribution) {
        const { id, set } = covered.contribution;
        confirmList<InvestmentContribution>(queryClient, investmentKeys.contributions(userId), (rows) => rows.map((row) => (row.id === id ? { ...row, ...set, updatedAt: now } : row)));
      }
      if (wrote.expense && covered.expense) confirmList(queryClient, transactionKeys.all(userId), setTransactionFields(covered.expense.id, covered.expense.set));
    },
    onSuccess: (_, vars) => sync(vars.debtId, { cash: cashOf.get(vars) }),
    onError: (_error, _vars, shown) => {
      restoreList(queryClient, shown?.expense);
      restoreList(queryClient, shown?.contributions);
      undo(shown);
      failed("debts.saveFailed")();
    },
  });
}

/** Deleting a loan, with its repayments and their money. One that paid part of a goal brings `covered`: its deposit and expense go too. */
export function useDeleteDebt() {
  const queryClient = useQueryClient();
  const { userId } = useDebtRefresh();
  return useOnceMutation({
    onceBy: (vars: { debtId: string }) => vars.debtId,
    mutationFn: ({ debtId, covered }: { debtId: string; covered?: { contributionId?: string; expenseId?: string } }) => deleteDebt(userId, debtId, covered),
    onSuccess: ({ transactionIds, contributionId }, { debtId }) => {
      const gone = new Set(transactionIds);
      confirmList<DebtWithStatus>(queryClient, debtKeys.all(userId), removeWhere<DebtWithStatus>((d) => d.id === debtId));
      if (gone.size > 0) confirmList<Transaction>(queryClient, transactionKeys.all(userId), removeWhere<Transaction>((t) => gone.has(t.id)));
      if (contributionId) confirmList(queryClient, investmentKeys.contributions(userId), removeWhere<InvestmentContribution>((c) => c.id === contributionId));
    },
    onError: failed("debts.deleteFailed"),
  });
}

/**
 * «Αρχείο» → delete, one or many: the closed debts and their repayment records go, their money stays in Συναλλαγές
 * (`deleteClosedDebts`) and a friend's goal deposit is unlinked. Online only, run once (`onceBy` the ids together); the lists on
 * the device follow with no read.
 */
export function useDeleteClosedDebts() {
  const queryClient = useQueryClient();
  const { userId } = useDebtRefresh();
  return useOnceMutation({
    onceBy: (debtIds: string[]) => [...debtIds].sort().join("|"),
    mutationFn: (debtIds: string[]) => deleteClosedDebts(userId, debtIds),
    onSuccess: (done) => {
      const gone = new Set([...done.debtIds, ...done.skipped]);
      confirmList<DebtWithStatus>(queryClient, debtKeys.all(userId), removeWhere<DebtWithStatus>((d) => gone.has(d.id)));
      const kept = new Set(done.keptTransactionIds);
      if (kept.size > 0) confirmList<Transaction>(queryClient, transactionKeys.all(userId), (rows) => rows.map((row) => (kept.has(row.id) ? { ...row, debtKept: true } : row)));
      const unlinked = new Set(done.unlinkedContributionIds);
      if (unlinked.size > 0)
        confirmList<InvestmentContribution>(queryClient, investmentKeys.contributions(userId), (rows) =>
          rows.map((row) => {
            if (!unlinked.has(row.id)) return row;
            const { debtId: _gone, ...rest } = row;
            void _gone;
            return rest as InvestmentContribution;
          }),
        );
    },
    onError: failed("debts.deleteFailed"),
  });
}

export function useRecordRepayment() {
  const { userId, sync, preview, cashFor, undo } = useDebtRefresh();
  const idOf = (data: CreateDebtPaymentDTO) => idsFor(paymentIds, data, () => newDocId("debtPayments"));
  return useOnceMutation<string, Error, CreateDebtPaymentDTO, DebtPreview>({
    onceBy: sameCall,
    mutationFn: (data) => createDebtPayment(userId, data, idOf(data), cashFor(data)),
    // The debt on screen with the repayment in, and the money it moves.
    onMutate: (data) => {
      const now = new Date();
      const payment = { ...withoutUndefined(data), id: idOf(data), userId, createdAt: now, updatedAt: now } as DebtPayment;
      return preview(data, reworked(data.debtId, (debt, payments) => ({ debt, payments: [...payments.filter((p) => p.id !== payment.id), payment] })), data.debtId);
    },
    onSuccess: (_, data) => sync(data.debtId, { cash: cashOf.get(data) }),
    onError: (_error, _data, shown) => {
      undo(shown);
      failed("debts.saveFailed")();
    },
  });
}

/** Deleting a repayment: its own records go with it, and the loan's later interest is worked out again. */
export function useDeleteRepayment() {
  const { userId, sync, cashWithout, keptAfterAll } = useDebtRefresh();
  return useOnceMutation({
    onceBy: (vars: { paymentId: string }) => vars.paymentId,
    mutationFn: (vars: { paymentId: string; debtId: string }) => deleteDebtPayment(userId, vars.paymentId, cashWithout(vars)),
    onSuccess: (_, vars) => sync(vars.debtId, { alsoRemove: repaymentCashIds(vars.paymentId), cash: cashOf.get(vars) }),
    onError: (_error, vars) => {
      keptAfterAll(vars);
      failed("debts.deleteFailed")();
    },
  });
}

export function useUpdateRepayment() {
  const queryClient = useQueryClient();
  const { userId, sync, preview, cashFor, undo } = useDebtRefresh();
  return useOnceMutation<void, Error, { paymentId: string; debtId: string; amount: number; date: Date; accountId?: string | null; notes?: string | null; /** The repayment's day as stored — see `useEditDebt`. */ storedDate?: Date }, DebtPreview>({
    onceBy: sameCall,
    // The repayment as stored already says all of it: nothing is written.
    unchangedWhen: ({ paymentId, debtId, amount, date, accountId, notes }) => {
      const stored = storedDebt(queryClient, userId, debtId)?.payments.find((p) => p.id === paymentId);
      // `undefined` here means «left as it is» — only what is given is compared.
      return (accountId === undefined || sameCard(stored?.accountId, accountId)) && sameAsStored(stored, withoutUndefined({ amount, date, accountId, notes }));
    },
    mutationFn: (vars) => {
      const { paymentId, amount, date, accountId, notes, storedDate } = vars;
      return updateDebtPayment(paymentId, { amount, date, accountId, notes }, storedDate, cashFor(vars));
    },
    // As `updateDebtPayment` writes it: `accountId: null` and an empty note take them off.
    onMutate: (vars) => {
      const { paymentId, debtId, amount, date, accountId, notes } = vars;
      return preview(
        vars,
        reworked(debtId, (debt, payments) => ({
          debt,
          payments: payments.map((p) => {
            if (p.id !== paymentId) return p;
            const next = { ...p, amount, date, updatedAt: new Date() } as DebtPayment & { accountId?: string; notes?: string };
            if (accountId === null) delete next.accountId;
            else if (accountId !== undefined) next.accountId = accountId;
            if (notes !== undefined) {
              if (notes && notes.trim()) next.notes = notes.trim();
              else delete next.notes;
            }
            return next;
          }),
        })),
        debtId,
      );
    },
    onSuccess: (_, vars) => sync(vars.debtId, { cash: cashOf.get(vars) }),
    onError: (_error, _vars, shown) => {
      undo(shown);
      failed("debts.saveFailed")();
    },
  });
}

/**
 * Once per visit to the Debts page: puts back any money that drifted from its debt (`debtCashDrift`). No reads; it writes only
 * what differs. Only with both lists fully loaded and settled: a list still loading reads as empty, and an empty list of debts
 * would take every debt's money out.
 */
export function useHealDebtCash(debtsQuery: { data?: DebtWithStatus[]; isSuccess: boolean; isFetching: boolean }, transactionsQuery: { data?: Transaction[]; isSuccess: boolean; isFetching: boolean }) {
  const { heal } = useDebtRefresh();
  const saving = useIsMutating();
  const done = useRef(false);

  useEffect(() => {
    if (done.current || saving > 0) return;
    if (!debtsQuery.isSuccess || debtsQuery.isFetching || !debtsQuery.data) return;
    if (!transactionsQuery.isSuccess || transactionsQuery.isFetching || !transactionsQuery.data) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
    done.current = true;
    heal(debtsQuery.data, transactionsQuery.data).catch((error) => {
      // Tried again on the next visit.
      done.current = false;
      console.error("debt money not healed", error);
    });
  }, [heal, saving, debtsQuery.isSuccess, debtsQuery.isFetching, debtsQuery.data, transactionsQuery.isSuccess, transactionsQuery.isFetching, transactionsQuery.data]);
}

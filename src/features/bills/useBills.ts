import { useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { sameCall, useOnceMutation } from "../../shared/hooks/useOnceMutation";
import { useAuth } from "../../shared/hooks/useAuth";
import { useToday } from "../../shared/hooks/useToday";
import { getBills, createBill, updateBill, deleteBill, getBillPayments, markBillPaid, markBillCleared, markBillPeriodsSettled, unmarkBillPaid, updateBillPayment, newDocId } from "../../firebase/firestore";
import { billsNeedingAttention, computeBillStatus, getInstallmentCount, type MonthForecastItem } from "./billsUtils";
import { billPaidRecords } from "./billPaid";
import { billKeys, byUrgency, editBills, editPayments, withoutPayment } from "./billCache";
import { insertTransaction, setTransactionFields, transactionKeys } from "../transactions/hooks/useTransactions";
import { confirmList, editList, idsFor, mergeFields, removeWhere, restoreList, upsertById, withoutUndefined, type ListSnapshot } from "../../lib/listCache";
import type { Bill, BillPayment, BillWithStatus, CreateBillDTO, Transaction, UpdateBillDTO } from "../../shared/types/IndexTypes";
import { sameAsStored } from "../../shared/utils/sameValues";

export { billKeys };

// `writeBatch.commit()` settles only once the server has acknowledged it, on a dropped connection never, so nothing waits
// for it: the cache is updated first, and a write that fails is rolled back with a message. Ids are made on this device up
// front, so undoing a payment before the server has answered deletes the right documents. See `listCache`.

/** Rolls both lists back to what they were if the write turns out to have failed. */
interface Rollback {
  bills?: ListSnapshot<BillWithStatus>;
  transactions?: ListSnapshot<Transaction>;
}

// ─── useBills ─────────────────────────────────────────────────────────────────

/**
 * How many bills are asking to be paid, for the menu's badge, the phone's menu dot and the «Πληρωμές» tab: one count on the
 * same bills and the same day (`useToday`). Reads the Bills screen's own query, so it costs one fetch wherever the app is
 * opened.
 */
export function useBillsNeedingAttention(): number {
  const { data: bills } = useBills();
  const today = useToday();
  return useMemo(() => billsNeedingAttention(bills ?? [], today), [bills, today]);
}

export function useBills() {
  const { currentUser } = useAuth();
  const userId = currentUser?.uid ?? "";

  return useQuery<BillWithStatus[]>({
    queryKey: billKeys.all(userId),
    enabled: !!userId,
    queryFn: async () => {
      const [bills, payments] = await Promise.all([getBills(userId), getBillPayments(userId)]);
      const now = new Date();
      return bills.map((bill) => computeBillStatus(bill, payments, now)).sort(byUrgency);
    },
  });
}

// ─── useCreateBill ────────────────────────────────────────────────────────────

/** One id per save, shared by the optimistic bill and the write — see `idsFor`. */
const createdBillIds = new WeakMap<CreateBillDTO, string>();

/** The bill `createBill` stores, as the cache holds it. */
function newBill(userId: string, id: string, data: CreateBillDTO): Bill {
  const { pause, startsOn, ...rest } = data;
  const now = new Date();
  return { ...withoutUndefined(rest), ...(pause ? { pause: withoutUndefined(pause) } : {}), ...(startsOn ? { startsOn } : {}), id, userId, isActive: rest.isActive ?? true, createdAt: now, updatedAt: now } as Bill;
}

/** What `updateBill` leaves in the document: `pause: null` removes the pause. */
function applyBillUpdate(bill: Bill, data: UpdateBillDTO): Bill {
  // As `updateBill` writes it: undefined left as stored, `null` (and an empty `startsOn`) taken off.
  const { pause, startsOn } = data;
  return mergeFields(bill, {
    ...data,
    pause: pause ? (withoutUndefined(pause) as Bill["pause"]) : pause,
    startsOn: startsOn === "" ? null : startsOn,
    updatedAt: new Date(),
  });
}

export function useCreateBill() {
  const { currentUser } = useAuth();
  const queryClient = useQueryClient();
  const userId = currentUser?.uid ?? "";
  const key = billKeys.all(userId);
  const idFor = (data: CreateBillDTO) => idsFor(createdBillIds, data, () => newDocId("bills"));

  return useOnceMutation<string, Error, CreateBillDTO, Rollback & { bill: Bill }>({
    onceBy: sameCall,
    mutationFn: (data: CreateBillDTO) => createBill(userId, data, idFor(data)),

    // Shown at once, like every other save behind `saveWithoutWaiting`: the
    // dialog closes before the server has answered, so the bill has to be there.
    onMutate: async (data) => {
      const bill = newBill(userId, idFor(data), data);
      return { bill, bills: await editList(queryClient, key, editBills(upsertById(bill))) };
    },

    onError: (_error, _data, context) => restoreList(queryClient, context?.bills),

    onSuccess: (_id, _data, context) => {
      if (context) confirmList(queryClient, key, editBills(upsertById(context.bill)));
    },
  });
}

// ─── useUpdateBill ────────────────────────────────────────────────────────────

export function useUpdateBill() {
  const { currentUser } = useAuth();
  const queryClient = useQueryClient();
  const userId = currentUser?.uid ?? "";
  const key = billKeys.all(userId);
  const edit = (billId: string, data: UpdateBillDTO) => editBills((bills) => bills.map((b) => (b.id === billId ? applyBillUpdate(b, data) : b)));

  return useOnceMutation<void, Error, { billId: string; data: UpdateBillDTO }, Rollback>({
    onceBy: sameCall,
    // The bill as stored already says all of it: nothing is written. As
    // `updateBill` writes it: undefined is left as stored, `null` takes a field off.
    unchangedWhen: ({ billId, data }) => sameAsStored(queryClient.getQueryData<BillWithStatus[]>(key)?.find((b) => b.id === billId), withoutUndefined(data)),
    mutationFn: ({ billId, data }) => updateBill(billId, data),
    onMutate: async ({ billId, data }) => ({ bills: await editList(queryClient, key, edit(billId, data)) }),
    onError: (_error, _vars, context) => restoreList(queryClient, context?.bills),
    onSuccess: (_void, { billId, data }) => confirmList(queryClient, key, edit(billId, data)),
  });
}

// ─── useDeleteBill ────────────────────────────────────────────────────────────

export function useDeleteBill() {
  const { currentUser } = useAuth();
  const queryClient = useQueryClient();
  const userId = currentUser?.uid ?? "";

  return useOnceMutation({
    onceBy: (billId) => billId,
    mutationFn: (billId: string) => deleteBill(userId, billId),
    // Deletes wait for the server, so the bill goes from the list once it has agreed, its payments with it. The expenses they
    // wrote stay, so the transactions list is not touched.
    onSuccess: (_result, billId) => confirmList(queryClient, billKeys.all(userId), editBills(removeWhere<Bill>((b) => b.id === billId))),
  });
}

// ─── useMarkBillPaid ──────────────────────────────────────────────────────────
// Also edits the transactions — paying a bill creates a mirrored expense.

export interface MarkPaidVars {
  bill: BillWithStatus;
  paidDate: Date;
  paidAmount?: number;
  periodKey?: string;
  /** Which instalment of the period this settles. Defaults to the next one owed. */
  installmentIndex?: number;
  /** The card or cash it was paid from; absent for the main account, as on any expense. */
  accountId?: string;
}

const paymentIds = new WeakMap<MarkPaidVars, { paymentId: string; transactionId: string }>();

export function useMarkBillPaid() {
  const { currentUser } = useAuth();
  const queryClient = useQueryClient();
  const userId = currentUser?.uid ?? "";
  const idsOf = (vars: MarkPaidVars) => idsFor(paymentIds, vars, () => ({ paymentId: newDocId("billPayments"), transactionId: newDocId("transactions") }));

  /** The payment and the expense `markBillPaid` writes, as the two caches hold them. */
  const rowsFor = (vars: MarkPaidVars) => {
    const { bill, paidDate, paidAmount, periodKey, installmentIndex, accountId } = vars;
    const { paymentId, transactionId } = idsOf(vars);
    const now = new Date();
    const records = billPaidRecords(bill, { periodKey: periodKey ?? bill.currentPeriodKey, installmentIndex, amount: paidAmount ?? bill.amount, paidDate, accountId }, transactionId);
    const payment = { ...withoutUndefined(records.payment), id: paymentId, userId, createdAt: now } as BillPayment;
    const expense = { ...withoutUndefined(records.expense), id: transactionId, userId, createdAt: now, updatedAt: now } as Transaction;
    return { payment, expense };
  };

  return useOnceMutation<{ paymentId: string; transactionId: string }, Error, MarkPaidVars, Rollback & { payment: BillPayment; expense: Transaction }>({
    // `paidAmount` carries the real figure for variable bills. `periodKey` defaults to the period we're in, but can name a
    // later one when the bill is settled ahead of time.
    onceBy: (vars) => `${vars.bill.id}|${vars.periodKey ?? vars.bill.currentPeriodKey}|${vars.installmentIndex ?? ""}`,
    mutationFn: (vars: MarkPaidVars) => {
      const { bill, paidDate, paidAmount, periodKey, installmentIndex, accountId } = vars;
      return markBillPaid(
        userId,
        { id: bill.id, name: bill.name, amount: bill.amount, categoryId: bill.categoryId },
        periodKey ?? bill.currentPeriodKey,
        paidDate,
        paidAmount,
        installmentIndex,
        idsOf(vars),
        accountId,
      );
    },

    onMutate: async (vars: MarkPaidVars) => {
      const { payment, expense } = rowsFor(vars);
      return {
        payment,
        expense,
        bills: await editList(queryClient, billKeys.all(userId), editPayments(upsertById(payment))),
        transactions: await editList(queryClient, transactionKeys.all(userId), insertTransaction(expense)),
      };
    },

    onError: (_error, _vars, context) => {
      restoreList(queryClient, context?.bills);
      restoreList(queryClient, context?.transactions);
    },

    onSuccess: (_ids, _vars, context) => {
      if (!context) return;
      confirmList(queryClient, billKeys.all(userId), editPayments(upsertById(context.payment)));
      confirmList(queryClient, transactionKeys.all(userId), insertTransaction(context.expense));
    },
  });
}

// One final figure for several unpaid periods, paid once from a card: see `markBillCleared` for how it is kept. Many
// periods paid at once (`[bill:prepay]`) are the same write, marked `together`.

export interface ClearBillVars {
  bill: BillWithStatus;
  /** The periods it settles, oldest first; the clearing is filed under the LAST. */
  periodKeys: string[];
  amount: number;
  paidDate: Date;
  accountId?: string;
  /** "YYYY-MM" when it was a final bill: the bill stops from that month. */
  stopFrom?: string;
  /** Many periods paid at once, not a clearing. */
  together?: true;
}

const clearIds = new WeakMap<ClearBillVars, { paymentId: string; transactionId: string; covered: string[] }>();

export function useClearBill() {
  const { currentUser } = useAuth();
  const queryClient = useQueryClient();
  const userId = currentUser?.uid ?? "";
  const idsOf = (vars: ClearBillVars) =>
    idsFor(clearIds, vars, () => ({ paymentId: newDocId("billPayments"), transactionId: newDocId("transactions"), covered: vars.periodKeys.slice(0, -1).map(() => newDocId("billPayments")) }));

  const rowsFor = (vars: ClearBillVars) => {
    const { bill, periodKeys, amount, paidDate, accountId, together } = vars;
    const { paymentId, transactionId, covered } = idsOf(vars);
    const now = new Date();
    const last = periodKeys[periodKeys.length - 1];
    const clearing = withoutUndefined({ id: paymentId, userId, billId: bill.id, periodKey: last, amount, paidDate, transactionId, covers: covered, together, createdAt: now }) as BillPayment;
    const rows = periodKeys.slice(0, -1).map((periodKey, i) => withoutUndefined({ id: covered[i], userId, billId: bill.id, periodKey, amount: 0, paidDate, coveredBy: paymentId, together, createdAt: now }) as BillPayment);
    const expense = withoutUndefined({ id: transactionId, userId, amount, type: "expense", categoryId: bill.categoryId, date: paidDate, description: bill.name, billId: bill.id, accountId, createdAt: now, updatedAt: now }) as Transaction;
    return { payments: [clearing, ...rows], expense };
  };

  const addAll = (payments: BillPayment[]) => editPayments((list) => payments.reduce((rows, payment) => upsertById(payment)(rows), list));
  const stopIt = (vars: ClearBillVars) => editBills((bills) => bills.map((b) => (b.id === vars.bill.id && vars.stopFrom ? { ...b, pause: { from: vars.stopFrom } } : b)));

  return useOnceMutation<{ paymentId: string; transactionId: string }, Error, ClearBillVars, Rollback & { payments: BillPayment[]; expense: Transaction }>({
    onceBy: (vars) => `${vars.bill.id}|clear|${vars.periodKeys.join(",")}`,
    mutationFn: (vars) => {
      const { paymentId, transactionId, covered } = idsOf(vars);
      const last = vars.periodKeys[vars.periodKeys.length - 1];
      return markBillCleared(
        userId,
        { id: vars.bill.id, name: vars.bill.name, categoryId: vars.bill.categoryId },
        last,
        vars.periodKeys.slice(0, -1).map((periodKey, i) => ({ id: covered[i], periodKey })),
        vars.paidDate,
        vars.amount,
        { paymentId, transactionId },
        vars.accountId,
        vars.stopFrom,
        vars.together,
      );
    },
    onMutate: async (vars) => {
      const { payments, expense } = rowsFor(vars);
      const bills = await editList<BillWithStatus>(queryClient, billKeys.all(userId), (list) => stopIt(vars)(addAll(payments)(list)));
      return { payments, expense, bills, transactions: await editList(queryClient, transactionKeys.all(userId), insertTransaction(expense)) };
    },
    onError: (_error, _vars, context) => {
      restoreList(queryClient, context?.bills);
      restoreList(queryClient, context?.transactions);
    },
    onSuccess: (_ids, vars, context) => {
      if (!context) return;
      confirmList<BillWithStatus>(queryClient, billKeys.all(userId), (list) => stopIt(vars)(addAll(context.payments)(list)));
      confirmList(queryClient, transactionKeys.all(userId), insertTransaction(context.expense));
    },
  });
}

// "I've paid these": overdue periods marked paid without a transaction. The money left outside the app and the balance is
// read from the transactions, so an expense would take it out a second time; the transactions cache is not touched.

export interface SettleOverdueVars {
  bill: BillWithStatus;
  /** The overdue periods or parts to mark — `billOverdue(bill).items`, less any unticked. */
  items: MonthForecastItem[];
}

const settledIds = new WeakMap<SettleOverdueVars, string[]>();

export function useSettleOverdue() {
  const { currentUser } = useAuth();
  const queryClient = useQueryClient();
  const userId = currentUser?.uid ?? "";
  const key = billKeys.all(userId);

  /**
   * One payment per item, as the bills cache and the batch both hold it: at what it was owed for, dated the day it fell due,
   * since when it was paid is not known.
   */
  const rowsFor = (vars: SettleOverdueVars): BillPayment[] => {
    const ids = idsFor(settledIds, vars, () => vars.items.map(() => newDocId("billPayments")));
    const split = getInstallmentCount(vars.bill) > 1;
    const now = new Date();
    return vars.items.map(
      (item, i) =>
        withoutUndefined({
          id: ids[i],
          userId,
          billId: vars.bill.id,
          periodKey: item.periodKey,
          // Filed like `markBillPaid` files them: an instalment by its index, a
          // bill paid in one go with none.
          installmentIndex: split ? item.installmentIndex : undefined,
          amount: item.amount,
          paidDate: item.date,
          createdAt: now,
        }) as BillPayment,
    );
  };
  const addAll = (payments: BillPayment[]) => editPayments((list) => payments.reduce((rows, payment) => upsertById(payment)(rows), list));

  return useOnceMutation<void, Error, SettleOverdueVars, Rollback & { payments: BillPayment[] }>({
    onceBy: (vars) => vars.bill.id,
    mutationFn: (vars) => markBillPeriodsSettled(userId, rowsFor(vars).map(({ id, billId, periodKey, installmentIndex, amount, paidDate }) => ({ id, billId, periodKey, installmentIndex, amount, paidDate }))),

    onMutate: async (vars) => {
      const payments = rowsFor(vars);
      return { payments, bills: await editList(queryClient, key, addAll(payments)) };
    },

    onError: (_error, _vars, context) => restoreList(queryClient, context?.bills),

    onSuccess: (_void, _vars, context) => {
      if (context) confirmList(queryClient, key, addAll(context.payments));
    },
  });
}

// ─── useUnmarkBillPaid ────────────────────────────────────────────────────────

export function useUnmarkBillPaid() {
  const { currentUser } = useAuth();
  const queryClient = useQueryClient();
  const userId = currentUser?.uid ?? "";
  // A clearing goes with the 0-rows of the periods it settled (`withoutPayment`).
  const dropPayment = (paymentId: string) => editPayments(withoutPayment(paymentId));
  const dropExpense = (transactionId: string) => removeWhere<Transaction>((t) => t.id === transactionId);

  return useOnceMutation<void, Error, { paymentId: string; transactionId?: string; covers: string[] | undefined }, Rollback>({
    onceBy: (vars) => vars.paymentId,
    mutationFn: ({ paymentId, transactionId, covers }) => unmarkBillPaid(userId, { id: paymentId, transactionId, covers }),

    onMutate: async ({ paymentId, transactionId }) => ({
      bills: await editList(queryClient, billKeys.all(userId), dropPayment(paymentId)),
      transactions: transactionId ? await editList(queryClient, transactionKeys.all(userId), dropExpense(transactionId)) : undefined,
    }),

    onError: (_error, _vars, context) => {
      restoreList(queryClient, context?.bills);
      restoreList(queryClient, context?.transactions);
    },

    onSuccess: (_void, { paymentId, transactionId }) => {
      confirmList(queryClient, billKeys.all(userId), dropPayment(paymentId));
      if (transactionId) confirmList(queryClient, transactionKeys.all(userId), dropExpense(transactionId));
    },
  });
}

// ─── useUpdateBillPayment ─────────────────────────────────────────────────────

export interface UpdatePaymentVars {
  paymentId: string;
  transactionId?: string;
  amount?: number;
  paidDate?: Date;
}

/** Corrects one recorded payment. Optimistic like the writes above: the write may never settle. */
export function useUpdateBillPayment() {
  const { currentUser } = useAuth();
  const queryClient = useQueryClient();
  const userId = currentUser?.uid ?? "";
  const editPayment = ({ paymentId, amount, paidDate }: UpdatePaymentVars) =>
    editPayments((payments) => payments.map((p) => (p.id === paymentId ? { ...p, ...(amount !== undefined && { amount }), ...(paidDate !== undefined && { paidDate }) } : p)));
  // The expense calls the same day `date`; the payment calls it `paidDate`.
  const editExpense = (transactionId: string, { amount, paidDate }: UpdatePaymentVars) => setTransactionFields(transactionId, { amount, date: paidDate });

  return useOnceMutation<void, Error, UpdatePaymentVars, Rollback>({
    onceBy: sameCall,
    // Nothing given, or the payment as stored already says it: nothing is written.
    unchangedWhen: ({ paymentId, amount, paidDate }) => {
      const changes = withoutUndefined({ amount, paidDate });
      if (Object.keys(changes).length === 0) return true;
      const payment = queryClient.getQueryData<BillWithStatus[]>(billKeys.all(userId))?.flatMap((b) => b.payments).find((p) => p.id === paymentId);
      return sameAsStored(payment, changes);
    },
    mutationFn: ({ paymentId, transactionId, amount, paidDate }: UpdatePaymentVars) => updateBillPayment({ id: paymentId, transactionId }, { amount, paidDate }),

    onMutate: async (vars: UpdatePaymentVars) => ({
      bills: await editList(queryClient, billKeys.all(userId), editPayment(vars)),
      transactions: vars.transactionId ? await editList(queryClient, transactionKeys.all(userId), editExpense(vars.transactionId, vars)) : undefined,
    }),

    onError: (_error, _vars, context) => {
      restoreList(queryClient, context?.bills);
      restoreList(queryClient, context?.transactions);
    },

    onSuccess: (_void, vars) => {
      confirmList(queryClient, billKeys.all(userId), editPayment(vars));
      if (vars.transactionId) confirmList(queryClient, transactionKeys.all(userId), editExpense(vars.transactionId, vars));
    },
  });
}

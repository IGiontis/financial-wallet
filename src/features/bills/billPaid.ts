import type { Bill, CreateBillPaymentDTO, CreateTransactionDTO } from "../../shared/types/IndexTypes";

/** One payment of a bill: which period, how much, when, from where. */
export interface PaidBill {
  periodKey: string;
  /** Which instalment of the period. Omitted when there is only one. */
  installmentIndex?: number;
  amount: number;
  paidDate: Date;
  /** Absent for the main account. */
  accountId?: string;
}

/** What paying a bill writes: the payment and the expense it is, each naming the bill. */
export function billPaidRecords(bill: Pick<Bill, "id" | "name" | "categoryId">, { periodKey, installmentIndex, amount, paidDate, accountId }: PaidBill, transactionId: string): { payment: CreateBillPaymentDTO; expense: CreateTransactionDTO } {
  return {
    payment: { billId: bill.id, periodKey, installmentIndex, amount, paidDate, transactionId },
    expense: { amount, type: "expense", categoryId: bill.categoryId, date: paidDate, description: bill.name, billId: bill.id, accountId },
  };
}

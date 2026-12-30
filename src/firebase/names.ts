import { arrayRemove, arrayUnion, doc, serverTimestamp } from "./firestoreApi";
import { db } from "./config";
import { commitLogged } from "./syncList";
import { requireConnection } from "../shared/utils/offlinePolicy";
import { cleanLine, cleanTextFields } from "../shared/utils/cleanText";

// Renames and merges that touch many records. In every batch here: ≤ 450 operations, committed in order; only documents
// known to exist are named (the live rules refuse an update of a missing one and fail the WHOLE batch; the emulator hides
// this); every updated record gets a new `updatedAt` for the delta sync, and a deletion is logged (`commitLogged`).

/** Firestore allows 500 operations per batch; stay clear of it. */
export const WRITE_CHUNK = 450;

export type NamesCollection = "transactions" | "bills" | "investmentGoals" | "users" | "categories";

export type NamesOp = { kind: "update"; collection: NamesCollection; id: string; data: Record<string, unknown> } | { kind: "delete"; collection: NamesCollection; id: string };

/**
 * The document an op names. Each collection by its literal name, never through a variable: the account-deletion list is
 * checked against every literal in the code (`ownedCollections.test.ts`).
 */
function refOf(op: NamesOp) {
  switch (op.collection) {
    case "transactions":
      return doc(db, "transactions", op.id);
    case "bills":
      return doc(db, "bills", op.id);
    case "investmentGoals":
      return doc(db, "investmentGoals", op.id);
    case "users":
      return doc(db, "users", op.id);
    case "categories":
      return doc(db, "categories", op.id);
  }
}

/** The ops in batches of at most `WRITE_CHUNK`, in the order given. */
export function chunkOps<T>(ops: readonly T[], size: number = WRITE_CHUNK): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < ops.length; i += size) chunks.push(ops.slice(i, i + size));
  return chunks;
}

/**
 * Commits the ops in order, a batch at a time. Callers put what makes the rest visible last (the category, after its records
 * have moved), so a failure part-way can be run again. Returns how many documents were written.
 */
export async function commitOps(userId: string, ops: readonly NamesOp[]): Promise<number> {
  let written = 0;
  for (const chunk of chunkOps(ops)) {
    await commitLogged(userId, (batch) => {
      for (const op of chunk) {
        const ref = refOf(op);
        if (op.kind === "delete") batch.delete(ref);
        else batch.update(ref, { ...cleanTextFields(op.data), updatedAt: serverTimestamp() });
      }
    });
    written += chunk.length;
  }
  return written;
}

/** The saved payees before an edit and after it. */
export interface SavedPayeesEdit {
  before: readonly string[];
  after: readonly string[];
}

/** Only what the edit takes out and puts in, never the list: a name another device added meanwhile stays, with no read. */
const savedPayeesOps = (userId: string, { before, after }: SavedPayeesEdit): NamesOp[] => {
  const [gone, added] = [before.filter((name) => !after.includes(name)), after.filter((name) => !before.includes(name))];
  return [...(gone.length > 0 ? [arrayRemove(...gone)] : []), ...(added.length > 0 ? [arrayUnion(...added)] : [])].map((savedPayees) => ({ kind: "update", collection: "users", id: userId, data: { savedPayees } }));
};

/** The saved payees edited by hand; with no connection it waits its turn like every single save. */
export const changeSavedPayees = (userId: string, edit: SavedPayeesEdit) => commitOps(userId, savedPayeesOps(userId, edit));

/**
 * A payee renamed on every record that carries it (`payeeRenameIds`) and in the saved list (undefined to leave it). The user
 * document goes last.
 */
export async function renamePayeeEverywhere(userId: string, transactionIds: readonly string[], to: string, saved?: SavedPayeesEdit): Promise<number> {
  requireConnection("bulk");
  const description = cleanLine(to);
  const ops: NamesOp[] = transactionIds.map((id) => ({ kind: "update", collection: "transactions", id, data: { description } }));
  if (saved) ops.push(...savedPayeesOps(userId, saved));
  return commitOps(userId, ops);
}

export interface CategoryMergeWrite {
  /** The category documents deleted at the end; none when a ready category is hidden. */
  deleteIds: readonly string[];
  /** Records to move, each known to exist, with the category it moves to. */
  transactions: readonly { id: string; to: string }[];
  bills: readonly { id: string; to: string }[];
  goals: readonly { id: string; to: string }[];
}

/**
 * Two categories made one: every transaction, bill and goal moved to the kept one, and the dropped documents deleted LAST, so
 * a failure part-way can be merged again. The caller first moves the incomes and Planner lines through `useWorkspaceSetting`,
 * the one path that keeps their device copy in step. Not queued offline: it ends in a deletion (`offlinePolicy`).
 */
export async function mergeCategoriesEverywhere(userId: string, plan: CategoryMergeWrite): Promise<number> {
  requireConnection("delete");
  const ops: NamesOp[] = [
    ...plan.transactions.map((m): NamesOp => ({ kind: "update", collection: "transactions", id: m.id, data: { categoryId: m.to } })),
    ...plan.bills.map((m): NamesOp => ({ kind: "update", collection: "bills", id: m.id, data: { categoryId: m.to } })),
    ...plan.goals.map((m): NamesOp => ({ kind: "update", collection: "investmentGoals", id: m.id, data: { categoryId: m.to } })),
  ];

  for (const id of plan.deleteIds) ops.push({ kind: "delete", collection: "categories", id });

  return commitOps(userId, ops);
}

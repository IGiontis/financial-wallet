// Every collection holding a user's documents, each carrying `userId`: deleting an account removes exactly these and then
// `users/{uid}` (`ownedCollections.test.ts` fails if one is missing). `budgets` is no longer written, but older accounts have
// documents in it. Of `categories` only the user's own: the seeded defaults carry no `userId` and are never touched.

export const OWNED_COLLECTIONS = ["transactions", "investmentGoals", "investmentContributions", "budgets", "categories", "bills", "billPayments", "debts", "debtPayments", "businessEntries"] as const;

export type OwnedCollection = (typeof OWNED_COLLECTIONS)[number];

/** The profile document, `users/{uid}`: keyed by the uid, not by a `userId` field. */
export const USERS_COLLECTION = "users";

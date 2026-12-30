import type { Currency } from "../utils/currency";

export interface User {
  id: string;
  email: string;
  username: string;
  firstName: string;
  lastName: string;
  displayName?: string;
  age?: number;
  country?: string;
  city?: string;
  photoUrl?: string;
  currency: Currency;
  baseCurrency: Currency;
  locale: string;
  // Older documents may still hold `openingBalance` / `openingBalanceDate`: nothing reads them, and deleting them would be a
  // write per account.
  /**
   * The planner's own state. On the user document because it is small, is read with it anyway and needs no security rule of its
   * own. Per-device preferences (which view a screen was left on) stay in `localStorage`.
   */
  workspace?: Record<string, unknown>;
  /** Payee list the user maintains for quick pick when adding a transaction. */
  savedPayees?: string[];
  createdAt: Date;
  updatedAt: Date;
  lastLoginAt?: Date;
}

export interface CreateUserDTO {
  email: string;
  username: string;
  firstName: string;
  lastName: string;
  displayName?: string;
  age?: number;
  country?: string;
  city?: string;
  currency?: Currency;
  baseCurrency?: Currency;
  locale?: string;
}

/** An update DTO's fields: undefined = not touched, `null` = cleared by the user (`forUpdate` in firebase/firestore.ts deletes the field). */
export interface UpdateUserDTO {
  username?: string;
  firstName?: string;
  lastName?: string;
  displayName?: string;
  age?: number | null;
  country?: string | null;
  city?: string | null;
  photoUrl?: string | null;
  currency?: Currency;
  baseCurrency?: Currency;
  locale?: string;
  workspace?: Record<string, unknown>;
}

export type { Currency };

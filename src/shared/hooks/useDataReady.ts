import { createContext, useContext } from "react";

/**
 * Whether the signed-in account's own data has come: its records, its
 * categories and its user document (R51, owner 2026-12-08 — «πριν φορτώσουν
 * τα δεδομένα δεν πρέπει να τον αφήσουμε να κάνει actions»). Until then every
 * action that would act on that data — the floating «+», a page's own «+», the
 * account menu with Settings and signing out — is shut, with «Φορτώνουν τα
 * δεδομένα σου…» on it. Worked out once in the app shell (`DataReadyProvider`,
 * MainLayout); outside it — a test, a public page — nothing is held back.
 *
 * It only ever turns on: a later read that fails keeps the data already here
 * (`noAnswerYet`), so nothing is shut again mid-use.
 */
export const DataReadyContext = createContext(true);

export const useDataReady = () => useContext(DataReadyContext);

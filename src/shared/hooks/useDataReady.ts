import { createContext, useContext } from "react";

/**
 * Whether the signed-in account's own data has come: its records, categories and user document. Until then every action on
 * it (the «+», the account menu) is shut. Worked out once in the shell (`DataReadyProvider`); outside it nothing is held
 * back. It only ever turns on: a later read that fails keeps the data already here (`noAnswerYet`).
 */
export const DataReadyContext = createContext(true);

export const useDataReady = () => useContext(DataReadyContext);

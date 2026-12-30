import { serverTimestamp } from "./firestoreApi";

/**
 * When a record was written (`createdAt`): the server's time, or, with no connection, this device's. The record may land hours
 * later, and a bank reading taken meanwhile holds it by the time it was really written (`isAfterReading`).
 */
export const writtenNow = () => (navigator.onLine === false ? new Date() : serverTimestamp());

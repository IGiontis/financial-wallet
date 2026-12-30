import { doc, setDoc, getDoc, updateDoc, serverTimestamp, deleteField, getDocFromServer } from "../firestoreApi";
import { db } from "../config";
import { shareUserRead } from "../syncList";
import { meterRead } from "../../lib/readMeter";
import { CHECK_INS_KEY, withCounted, type BalanceCheckIn, type CountedChange } from "../../features/accounts/accountsUtils";
import { cleanTextFields, cleanDocument } from "../../shared/utils/cleanText";
import type { User, CreateUserDTO, UpdateUserDTO } from "../../shared/types/IndexTypes";
import { forUpdate, withoutUndefinedDeep } from "./writes";

export const createUser = async (uid: string, data: CreateUserDTO) => {
  const currency = data.currency ?? "EUR";
  await setDoc(doc(db, "users", uid), {
    ...cleanDocument({ ...data }),
    id: uid,
    currency, // display currency — can be changed later
    baseCurrency: currency, // base currency — set once, never changes
    locale: data.locale ?? "en",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
};

/** `fromServer`: the account's own copy as it is now, with this device's queued writes on it, or an error: never the device's cache. */
export const getUser = async (uid: string, fromServer = false) => {
  const read = (fromServer ? getDocFromServer : getDoc)(doc(db, "users", uid));
  shareUserRead(uid, read);
  const snap = await read;
  meterRead("users", 1, !!snap.metadata?.fromCache);
  return snap.exists() ? (snap.data() as User) : null;
};

export const updateUser = async (uid: string, data: UpdateUserDTO) => {
  // `null` clears a field (a city taken off the profile), undefined leaves it — see `forUpdate`.
  await updateDoc(doc(db, "users", uid), {
    ...forUpdate(data),
    updatedAt: serverTimestamp(),
  });
};

/**
 * One key of the workspace, by a dotted path: Firestore merges it in place. Sending the whole `workspace` object would erase
 * whatever another screen had changed in between.
 */
export const saveWorkspaceValue = async (uid: string, key: string, value: unknown) => {
  await updateDoc(doc(db, "users", uid), workspaceField(key, value));
};

// The whole value replaces the stored one, so a field the screen took off an entry goes from the server too. A nested
// `undefined` is how a screen says «none», and Firestore would refuse the whole write for it: left out instead.
export const workspaceField = (key: string, value: unknown) => ({ [`workspace.${key}`]: cleanTextFields(withoutUndefinedDeep(value)) ?? deleteField(), updatedAt: serverTimestamp() });

/**
 * The bank readings that had counted a record being corrected, corrected with it, for the batch that corrects the record: apart, a
 * save that is refused or a closed app would leave one without the other. Worked out on the account's own copy (one read), so a
 * reading another device took since is not lost. Undefined when none had counted it.
 */
export const correctedReadings = async (userId: string, counted: CountedChange | undefined): Promise<BalanceCheckIn[] | undefined> => {
  const stored = counted && (await getUser(userId))?.workspace?.[CHECK_INS_KEY];
  if (!counted || !Array.isArray(stored)) return undefined;
  const corrected = withCounted(counted, stored);
  return corrected === stored ? undefined : corrected;
};

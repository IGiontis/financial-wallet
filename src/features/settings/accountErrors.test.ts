import { describe, expect, it } from "vitest";
import { AccountDeletionError } from "../../firebase/accountDeletion";
import { OfflineActionError } from "../../shared/utils/offlinePolicy";
import en from "../../i18n/locales/en.json";
import { deleteErrorKey, signInErrorKey } from "./accountErrors";

const word = (key: string) => key.split(".").reduce<unknown>((at, part) => (at as Record<string, unknown> | undefined)?.[part], en);

describe("what a refused change of the account says", () => {
  it("names the wrong password, the taken email and the missing connection, and has a word for anything else", () => {
    const said = ["auth/wrong-password", "auth/invalid-credential", "auth/email-already-in-use", "auth/network-request-failed", "auth/something-new"].map((code) => signInErrorKey({ code }));
    expect(said).toEqual(["errors.wrongPassword", "errors.wrongPassword", "errors.emailInUse", "errors.offline", "errors.generic"]);
    expect([undefined, "no", new Error("no")].map(signInErrorKey)).toEqual(Array(3).fill("errors.generic"));
    expect(said.map((key) => typeof word(key))).toEqual(Array(5).fill("string"));
  });

  it("tells where a deletion stopped: before the data, half-way, or with only the sign-in left", () => {
    const at = (stage: "identity" | "data" | "sign-in", code: string) => deleteErrorKey(new AccountDeletionError(stage, { code }));
    const said = [at("data", "x"), at("sign-in", "x"), at("identity", "auth/popup-closed-by-user"), at("identity", "auth/user-mismatch"), at("identity", "auth/wrong-password")];
    expect(said).toEqual(["settings.deleteUnfinished", "settings.deleteSignInLeft", "settings.deleteGoogleCancelled", "settings.deleteGoogleOtherAccount", "errors.wrongPassword"]);
    expect(said.map((key) => typeof word(key))).toEqual(Array(5).fill("string"));
  });

  it("offline, says it cannot delete now", () => {
    const offline = Object.create(OfflineActionError.prototype) as OfflineActionError;
    expect(deleteErrorKey(offline)).toBe("common.offlineDelete");
  });
});

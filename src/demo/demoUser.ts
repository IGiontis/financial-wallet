import type { User } from "firebase/auth";

// What `AuthContext` hands every screen in place of Firebase's user. Every query key carries its id, which keeps the
// demo's cache apart from a real account's. It has none of `User`'s methods: there is no session behind it.

export const DEMO_UID = "demo";
// A reserved example domain: nobody can own it, so nothing can ever be sent to it.
export const DEMO_EMAIL = "demo@example.com";

export const demoUser = Object.freeze({
  uid: DEMO_UID,
  email: DEMO_EMAIL,
  emailVerified: true,
  displayName: "Demo",
  isAnonymous: false,
  photoURL: null,
  phoneNumber: null,
  providerId: "firebase",
  tenantId: null,
  metadata: {},
  providerData: [{ providerId: "password", uid: DEMO_EMAIL, email: DEMO_EMAIL, displayName: null, phoneNumber: null, photoURL: null }],
}) as unknown as User;

import type { QueryClient } from "@tanstack/react-query";
import type { i18n as I18n } from "i18next";
import { demoCollections, demoData, type DemoLanguage } from "./fixtures";
import { doc, memoryCollection, memoryTouched, resetMemoryFirestore, updateDoc } from "./memoryFirestore";
import { notifyDemoReseed, watchForSignIn } from "./demoMode";
import { DEMO_UID } from "./demoUser";
import { isCurrency } from "../shared/utils/currency";

// When the language changes, an account nobody has touched is made again in the new one (its bills, shops and goals
// are words) and every query reset. One the visitor has written to is kept: only the language it says it is in follows.

export const demoLanguage = (language: string | undefined): DemoLanguage => (language?.startsWith("el") ? "el" : "en");

let seededIn: DemoLanguage | undefined;

/** Puts a fresh account in the store and has every other copy dropped; the chosen display currency carries over. Returns the language. */
export function seedDemo(language: string | undefined, now: Date = new Date()): DemoLanguage {
  const lang = demoLanguage(language);
  const previous = memoryCollection("users")[DEMO_UID];
  const data = demoData(lang, now);
  if (isCurrency(previous?.currency)) data.user.currency = previous.currency;
  resetMemoryFirestore(demoCollections(data));
  notifyDemoReseed();
  seededIn = lang;
  return lang;
}

/**
 * Seeds the store, keeps it in the app's language, and leaves the demo once someone signs in. Called once, as the
 * page loads. Returns the unsubscribe, for tests.
 */
export function startDemo(i18n: I18n, queryClient: QueryClient): () => void {
  seedDemo(i18n.resolvedLanguage ?? i18n.language);
  const onLanguage = (language: string) => {
    const lang = demoLanguage(language);
    if (lang === seededIn) return;
    if (memoryTouched()) {
      // The visitor's account stays; only what it says its language is
      // changes, so the next read of the user does not turn the app back.
      seededIn = lang;
      // In memory: nothing to fail, and nothing kept.
      void updateDoc(doc(null, "users", DEMO_UID), { locale: lang }).catch(() => {});
      return;
    }
    seedDemo(language);
    void queryClient.resetQueries();
  };
  i18n.on("languageChanged", onLanguage);
  const stopWatching = watchForSignIn();
  return () => {
    i18n.off("languageChanged", onLanguage);
    stopWatching();
  };
}

import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import LanguageDetector from "i18next-browser-languagedetector";
import names from "virtual:names";

// ─── Supported languages ──────────────────────────────────────────────────────
// Add a locale here and drop a matching JSON file in ./locales to support it.

export const SUPPORTED_LANGUAGES = [
  { code: "en", label: "English", flag: "🇬🇧" },
  { code: "el", label: "Ελληνικά", flag: "🇬🇷" },
] as const;

export type LanguageCode = (typeof SUPPORTED_LANGUAGES)[number]["code"];

export const LANGUAGE_STORAGE_KEY = "app-language";

// Locale used for number/date formatting per language
export const INTL_LOCALES: Record<LanguageCode, string> = {
  en: "en-US",
  el: "el-GR",
};

/** The Intl locale for an i18next language code — "el" → "el-GR", anything unknown → English. */
export function intlLocale(language: string | undefined): string {
  return INTL_LOCALES[languageCode(language)];
}

// A device downloads only the language it reads. Until `loadLanguage` brings a language's file it has just the names that must be
// known in every language at once (`virtual:names`, vite.start.ts).

const FILES: Record<LanguageCode, () => Promise<{ default: object }>> = {
  en: () => import("./locales/en.json"),
  el: () => import("./locales/el.json"),
};
const loading = new Map<LanguageCode, Promise<void>>();
let wanted: LanguageCode | undefined;

/** The language's words, downloaded once. Rejects when they do not come; the next call tries again. */
export function loadLanguage(code: LanguageCode): Promise<void> {
  const under = loading.get(code);
  if (under) return under;
  const coming = FILES[code]().then((words) => void i18n.addResourceBundle(code, "translation", words.default, true, true));
  loading.set(code, coming);
  coming.catch(() => loading.delete(code));
  return coming;
}

/** The app's language for a stored or a browser's code: "el-GR" → "el", anything unknown → English. */
export const languageCode = (language: string | undefined): LanguageCode => SUPPORTED_LANGUAGES.find((l) => language?.startsWith(l.code))?.code ?? "en";

/**
 * Turns the app to another language once its words are here, so the screen never shows a bare key. False when they did not
 * come (no connection): the app stays in the language it has.
 */
export async function switchLanguage(language: string): Promise<boolean> {
  const code = languageCode(language);
  wanted = code;
  try {
    await loadLanguage(code);
  } catch {
    return false;
  }
  // Asked for the other one meanwhile: the last answer asked for is the one that counts.
  if (wanted === code) await i18n.changeLanguage(code);
  return true;
}

// Follows the UI language from the first render: screen readers pick their voice from `lang`, and CSS `text-transform:
// uppercase` only drops Greek accents when it says Greek. Registered before `init` so the initial language counts too.

const syncDocumentLanguage = () => {
  if (typeof document !== "undefined" && i18n.resolvedLanguage) document.documentElement.lang = i18n.resolvedLanguage;
};
i18n.on("languageChanged", syncDocumentLanguage);

i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources: {
      // Copies: a language's words are added into these.
      en: { translation: structuredClone(names.en) },
      el: { translation: structuredClone(names.el) },
    },
    fallbackLng: "en",
    supportedLngs: SUPPORTED_LANGUAGES.map((l) => l.code),
    // "el-GR" and "el" should both resolve to our "el" bundle
    load: "languageOnly",
    interpolation: {
      escapeValue: false, // React already escapes
    },
    detection: {
      order: ["localStorage", "navigator"],
      lookupLocalStorage: LANGUAGE_STORAGE_KEY,
      caches: ["localStorage"],
    },
  });

syncDocumentLanguage();

export default i18n;

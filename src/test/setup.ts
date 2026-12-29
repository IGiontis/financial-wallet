// jest-dom matchers for `expect`. React Testing Library cleans the DOM up after each test by itself, since Vitest's globals are
// enabled.
import "@testing-library/jest-dom/vitest";
import { loadLanguage } from "../i18n";

// Tests read the words of both languages at once, as nothing in the app does.
await Promise.all([loadLanguage("en"), loadLanguage("el")]);

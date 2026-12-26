import type { TFunction } from "i18next";

/**
 * Yup schemas are built outside React and cannot call `t()`, so they store an i18n key as the message, with an optional count
 * (`"validation.maxChars|40"`), resolved here. Anything that is not a `validation.*` key passes through untouched.
 */
export function validationMessage(message: unknown, t: TFunction): string | undefined {
  if (typeof message !== "string") return undefined;
  const [key, count] = message.split("|");
  if (!key.startsWith("validation.")) return message;
  return count ? t(key, { count: Number(count) }) : t(key);
}

/**
 * What every dialog that takes data is opened with: a click on the backdrop does not close it, so a stray tap cannot throw
 * away a half-filled form. Dialogs that only show something leave it out.
 */
export const FORM_MODAL = { backdrop: "static" } as const;

/** Which way the money in this dialog goes, or that it is a goal's or an investment's own. */
export type MoneyTone = "expense" | "income" | "goal" | "invest";

/**
 * The tone a money dialog wears on its HEADER only, so the red and green figures in the body stay readable: red for money
 * going out or owed by you, green for money coming in or owed to you. A dialog with no direction (a transfer, a bank
 * reading) passes nothing. Colours: styles/theme.css.
 */
export const moneyToneHead = (tone: MoneyTone | null | undefined | false): string | undefined => (tone ? `tone-head tone-head-${tone}` : undefined);

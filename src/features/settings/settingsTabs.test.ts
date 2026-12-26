import { describe, expect, it } from "vitest";
import el from "../../i18n/locales/el.json";
import en from "../../i18n/locales/en.json";
import { DEFAULT_SETTINGS_TAB, SETTINGS_TABS, isSettingsTab, settingsTabPath } from "./settingsTabs";

const words = (locale: object, key: string) => key.split(".").reduce<unknown>((at, part) => (at as Record<string, unknown> | undefined)?.[part], locale);

describe("the Settings tabs", () => {
  it("each has its own address, in this order, and opens on the profile", () => {
    expect(SETTINGS_TABS.map((tab) => settingsTabPath(tab.id))).toEqual(["/settings/profile", "/settings/preferences", "/settings/data", "/settings/account"]);
    expect(DEFAULT_SETTINGS_TAB).toBe("profile");
  });

  it("each has its name in both languages", () => {
    for (const { labelKey } of SETTINGS_TABS) for (const locale of [el, en]) expect(words(locale, labelKey), labelKey).toEqual(expect.any(String));
  });

  it("an address with no such tab is not one", () => {
    expect(["profile", "preferences", "data", "account"].every(isSettingsTab)).toBe(true);
    for (const other of [undefined, "", "Profile", "security", "profile/"]) expect(isSettingsTab(other), String(other)).toBe(false);
  });
});

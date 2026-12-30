import type { Dispatch, SetStateAction } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useFormik } from "formik";
import { useTranslation } from "react-i18next";
import { toast } from "react-toastify";
import { tellFailure } from "../../shared/feedback/tellFailure";
import * as Yup from "yup";
import { updateUser } from "../../firebase/firestore";
import { switchLanguage } from "../../i18n";
import { mergeFields } from "../../lib/listCache";
import { exchangeRateKeys } from "../../shared/hooks/useCurrencyConverter";
import type { UpdateUserDTO, User } from "../../shared/types/IndexTypes";
import { CURRENCIES, type Currency } from "../../shared/utils/currency";
import { sameValues } from "../../shared/utils/sameValues";
import { DISPLAY_NAME_MAX, cleanDisplayName } from "./displayName";

// The two forms that change the user's document. The page holds them, not the tabs: what is typed stays while another tab is open.

/** The profile as its form shows it — what «No change, no Save» compares with. */
export const profileStored = (user: User | null) => ({
  firstName: user?.firstName ?? "",
  lastName: user?.lastName ?? "",
  displayName: user?.displayName ?? "",
  username: user?.username ?? "",
  age: (user?.age ?? "") as number | "",
  city: user?.city ?? "",
  country: user?.country ?? "",
});

/** The preferences as their form shows them; the language falls back to the one on screen. */
export const prefsStored = (user: User | null, shownLanguage: string | undefined) => ({
  currency: user?.currency ?? "EUR",
  locale: user?.locale ?? shownLanguage ?? "en",
});

interface StoredUser {
  uid: string;
  userData: User | null;
  setUserData: Dispatch<SetStateAction<User | null>>;
}

export function useProfileForm({ uid, userData, setUserData }: StoredUser) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  return useFormik({
    enableReinitialize: true,
    initialValues: profileStored(userData),
    validationSchema: Yup.object({
      firstName: Yup.string().required("validation.firstNameRequired").max(50, "validation.maxChars|50"),
      lastName: Yup.string().required("validation.lastNameRequired").max(50, "validation.maxChars|50"),
      displayName: Yup.string().trim().max(DISPLAY_NAME_MAX, `validation.maxChars|${DISPLAY_NAME_MAX}`),
      username: Yup.string()
        .required("validation.usernameRequired")
        .min(3, "validation.minChars|3")
        .max(30, "validation.maxChars|30")
        .matches(/^[a-zA-Z0-9_]+$/, "validation.usernameFormat"),
      age: Yup.number().typeError("validation.mustBeNumber").min(13, "validation.atLeast|13").max(120, "validation.atMost|120").optional(),
      city: Yup.string().max(100, "validation.maxChars|100"),
      country: Yup.string().max(100, "validation.maxChars|100"),
    }),
    onSubmit: async (values) => {
      // «No change, no Save»: nothing changed, nothing written, nothing said.
      if (sameValues(profileStored(userData), values)) return;
      try {
        const data: UpdateUserDTO = {
          firstName: values.firstName,
          lastName: values.lastName,
          // "" clears it: the name shown goes back to Google's or the username (see `resolveDisplayName`).
          displayName: cleanDisplayName(values.displayName),
          username: values.username,
          // Cleared: `null`, so the stored value is taken off (`updateUser` → `forUpdate`).
          age: values.age ? Number(values.age) : null,
          city: values.city.trim() ? values.city : null,
          country: values.country.trim() ? values.country : null,
        };
        // Written straight into the cache, so the Topbar updates; no invalidate afterwards, which would re-read the document we
        // just wrote. An edit never waits for the server: a refusal puts it back and says so.
        const key = exchangeRateKeys.user(uid);
        const before = queryClient.getQueryData<User | null>(key);
        queryClient.setQueryData(key, (old: User | null) => mergeFields((old ?? {}) as User, data));
        // What the form compares with is now what was saved: Save waits for the next change.
        const userBefore = userData;
        setUserData((old) => (old ? mergeFields(old, data) : old));
        updateUser(uid, data).catch((error) => {
          queryClient.setQueryData(key, before);
          setUserData(userBefore);
          tellFailure(t("settings.profileUpdateFailed"), error);
        });

        toast.success(t("settings.profileUpdated"));
      } catch (error) {
        tellFailure(t("settings.profileUpdateFailed"), error);
      }
    },
  });
}

export function usePreferencesForm({ uid, userData, setUserData }: StoredUser) {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  return useFormik({
    enableReinitialize: true,
    initialValues: prefsStored(userData, i18n.resolvedLanguage),
    validationSchema: Yup.object({
      currency: Yup.string().oneOf(CURRENCIES).required(),
      locale: Yup.string().required(),
    }),
    onSubmit: async (values) => {
      // «No change, no Save»: nothing changed, nothing written, nothing said.
      if (sameValues(prefsStored(userData, i18n.resolvedLanguage), values)) return;
      try {
        // Never waits for the server: on screen at once, put back and said if refused.
        const key = exchangeRateKeys.user(uid);
        const before = queryClient.getQueryData<User | null>(key);
        const userBefore = userData;
        setUserData((old) => (old ? ({ ...old, currency: values.currency, locale: values.locale } as User) : old));
        updateUser(uid, {
          currency: values.currency as Currency,
          locale: values.locale,
        }).catch((error) => {
          queryClient.setQueryData(key, before);
          setUserData(userBefore);
          tellFailure(t("settings.preferencesFailed"), error);
        });
        // Apply the language immediately — i18next persists it to localStorage
        const turned = await switchLanguage(values.locale);
        queryClient.setQueryData(key, (old: User | null) => ({ ...(old ?? {}), currency: values.currency, locale: values.locale }) as User);
        if (turned) toast.success(t("settings.preferencesSaved"));
        else toast.error(t("nav.languageFailed"));
      } catch (error) {
        tellFailure(t("settings.preferencesFailed"), error);
      }
    },
  });
}

export type ProfileForm = ReturnType<typeof useProfileForm>;
export type PreferencesForm = ReturnType<typeof usePreferencesForm>;

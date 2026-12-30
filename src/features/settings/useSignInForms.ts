import { useFormik } from "formik";
import { useTranslation } from "react-i18next";
import { toast } from "react-toastify";
import * as Yup from "yup";
import { reauthenticate, updateUserEmail, updateUserPassword } from "../../firebase/auth";
import { signInErrorKey } from "./accountErrors";

/** The change of email and the change of password; each asks for the current password first. Held by the page, like the other forms. */
export function useSignInForms() {
  const { t } = useTranslation();
  const emailForm = useFormik({
    initialValues: { newEmail: "", currentPassword: "" },
    validationSchema: Yup.object({
      newEmail: Yup.string().email("validation.emailInvalid").required("validation.emailRequired"),
      currentPassword: Yup.string().required("validation.currentPasswordRequired"),
    }),
    onSubmit: async (values, { resetForm }) => {
      try {
        await reauthenticate(values.currentPassword);
        await updateUserEmail(values.newEmail);
        toast.success(t("settings.emailVerificationSent"));
        resetForm();
      } catch (err) {
        toast.error(t(signInErrorKey(err)));
      }
    },
  });

  const passwordForm = useFormik({
    initialValues: { currentPassword: "", newPassword: "", confirmPassword: "" },
    validationSchema: Yup.object({
      currentPassword: Yup.string().required("validation.currentPasswordRequired"),
      newPassword: Yup.string().required("validation.newPasswordRequired").min(6, "validation.passwordMin"),
      confirmPassword: Yup.string()
        .required("validation.confirmPasswordRequired")
        .oneOf([Yup.ref("newPassword")], "validation.passwordsNoMatch"),
    }),
    onSubmit: async (values, { resetForm }) => {
      try {
        await reauthenticate(values.currentPassword);
        await updateUserPassword(values.newPassword);
        toast.success(t("settings.passwordChanged"));
        resetForm();
      } catch (err) {
        toast.error(t(signInErrorKey(err)));
      }
    },
  });

  return { emailForm, passwordForm };
}

export type SignInForms = ReturnType<typeof useSignInForms>;

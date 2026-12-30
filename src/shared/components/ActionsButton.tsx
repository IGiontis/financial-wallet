import type { Ref } from "react";
import { useTranslation } from "react-i18next";
import { ActionButton } from "../buttons";

/** «Ενέργειες» in the foot of a window to read: turns it to what can be done (`useWindowViews`). */
export function ActionsButton({ onClick, ref }: { onClick: () => void; ref?: Ref<HTMLSpanElement> }) {
  const { t } = useTranslation();
  return (
    <ActionButton intent="secondary" onClick={onClick}>
      <span ref={ref}>{t("common.actions")}</span>
    </ActionButton>
  );
}

import { Alert } from "reactstrap";
import { ActionButton } from "../buttons";
import { useTranslation } from "react-i18next";
import type { NameMatch } from "../utils/nameMatch";

/**
 * What a typed name meets, said under the field: the same name is refused, a similar one only suggested; one tap takes the
 * one already there (`onUse`). See `matchName`. `label` is the existing one as the reader knows it (a built-in category in
 * their language); `useLabel` words the button when taking it means more than picking it (merging).
 */
export function NameCheck({ match, label, onUse, useLabel }: { match: NameMatch<unknown>; label?: string; onUse?: () => void; useLabel?: string }) {
  const { t } = useTranslation();
  if (!match) return null;
  const name = label ?? match.name;
  const button = onUse && (
    <ActionButton type="button" size="sm" intent="secondary" className="flex-shrink-0" onClick={onUse}>
      {useLabel ?? t("names.useExisting", { name })}
    </ActionButton>
  );

  if (match.kind === "same")
    return (
      <Alert color="warning" className="d-flex flex-wrap align-items-center gap-2 py-2 mt-2 mb-0" style={{ fontSize: "var(--fs-small)" }} role="alert" data-testid="name-exists">
        <span className="text-break" style={{ minWidth: 0, flex: "1 1 10rem" }}>
          {t("names.exists", { name })}
        </span>
        {button}
      </Alert>
    );

  return (
    <div className="d-flex flex-wrap align-items-center gap-2 mt-2" style={{ fontSize: "var(--fs-small)" }} role="status" data-testid="name-similar">
      <span className="text-body-secondary text-break" style={{ minWidth: 0, flex: "1 1 10rem" }}>
        {t("names.didYouMean", { name })}
      </span>
      {button}
    </div>
  );
}

export default NameCheck;

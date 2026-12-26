import { FormFeedback, Label } from "reactstrap";
import { useTranslation } from "react-i18next";
import { ChoiceTiles } from "../../../shared/components/ChoiceTiles";
import { DateField } from "../../../shared/components/DateField";
import { MoneyInput } from "../../../shared/components/MoneyInput";
import { RequiredMark } from "../../../shared/components/RequiredMark";
import { useCurrencyConverter } from "../../../shared/hooks/useCurrencyConverter";
import type { GoalRefundAsk } from "./useGoalRefund";
import styles from "./css/GoalEnd.module.css";

/** «Γυρίζουν 100 € στην Alpha Bank. Μένουν 130 € ως έξοδα.» Empty until it is answered. */
function useRefundWords(refund: GoalRefundAsk): string {
  const { t } = useTranslation();
  const { format } = useCurrencyConverter();
  if (!refund.asked || !refund.ready) return "";
  return [
    ...refund.cards().map(({ amount, account }) => t(account?.kind === "cash" ? "goalRefund.toCash" : account ? "goalRefund.toCard" : "goalRefund.toYou", { amount: format(amount), card: account?.name })),
    ...(refund.alreadyRead ? [t("goalRefund.alreadyRead")] : []),
    refund.lost > 0.005 ? t("goalRefund.stay", { amount: format(refund.lost) }) : t("goalRefund.noneStay"),
  ].join(" ");
}

/** What became of the money a goal that did not happen had already paid: one question for all of it, payment by payment only for «Μόνο μερικά». */
export function GoalRefundFields({ refund }: { refund: GoalRefundAsk }) {
  const { t } = useTranslation();
  const { format } = useCurrencyConverter();
  const words = useRefundWords(refund);
  const { expenses, choice, typed, setTyped, tried, wrong } = refund;
  const single = expenses.length === 1 ? expenses[0] : undefined;

  const amountFor = (id: string, name: string, paid: number) => (
    <MoneyInput
      id={`refund-${id}`}
      min={0}
      required={!!single}
      value={typed[id] ?? ""}
      onChange={(value) => setTyped({ ...typed, [id]: value })}
      invalid={tried && wrong.includes(id)}
      placeholder={single ? undefined : String(paid)}
      ariaLabel={t("goalRefund.howMuchOf", { name })}
    >
      <FormFeedback>{t("goalRefund.upTo", { amount: format(paid) })}</FormFeedback>
    </MoneyInput>
  );

  return (
    <div className={styles.fields}>
      <div>
        <p className="small text-body-secondary mb-1">{t("goalRefund.hadPaid", { amount: format(refund.paid) })}</p>
        <p className={styles.ask}>
          {t("goalRefund.ask")}
          <RequiredMark />
        </p>
        <ChoiceTiles
          label={t("goalRefund.ask")}
          required
          value={choice ?? null}
          onPick={(key) => {
            refund.setChoice(key);
            refund.setTried(false);
          }}
          choices={[
            { key: "none", title: t("goalRefund.none"), hint: t("goalRefund.noneHint") },
            { key: "all", title: t("goalRefund.all"), hint: t("goalRefund.allHint") },
            { key: "some", title: t("goalRefund.some"), hint: t("goalRefund.someHint") },
          ]}
        />
        {tried && choice === undefined && <div className="invalid-feedback d-block">{t("goalRefund.pick")}</div>}
      </div>

      {choice === "some" && single && (
        <div>
          <Label for={`refund-${single.id}`} className="small fw-medium">
            {t("goalRefund.howMuch")}
            <RequiredMark />
          </Label>
          {amountFor(single.id, single.description, Math.abs(single.amount))}
        </div>
      )}

      {choice === "some" && !single && (
        <div role="group" aria-label={t("goalRefund.which")}>
          <p className="small fw-medium mb-2">
            {t("goalRefund.which")}
            <RequiredMark />
          </p>
          <div className={styles.refunds}>
            {expenses.map((tx) => {
              const on = typed[tx.id] !== undefined;
              const toggle = () => {
                const { [tx.id]: _off, ...rest } = typed;
                setTyped(on ? rest : { ...typed, [tx.id]: "" });
              };
              return (
                <div key={tx.id} className={styles.refund}>
                  <label className={styles.refundName}>
                    <input type="checkbox" className="form-check-input mt-0" checked={on} onChange={toggle} />
                    <span>
                      {tx.description || "—"}
                      <span className="d-block small text-body-secondary">{t("goalRefund.gave", { amount: format(Math.abs(tx.amount)) })}</span>
                    </span>
                  </label>
                  <div className={styles.refundAmount}>{on ? amountFor(tx.id, tx.description, Math.abs(tx.amount)) : <span className="small text-body-secondary">{t("goalRefund.notBack")}</span>}</div>
                </div>
              );
            })}
          </div>
          {tried && wrong.length === 0 && refund.back <= 0.005 && <div className="invalid-feedback d-block">{t("goalRefund.pickOne")}</div>}
        </div>
      )}

      {(choice === "all" || choice === "some") && (
        <div>
          <Label className="small fw-medium">
            {t("goalRefund.when")}
            <RequiredMark />
          </Label>
          <DateField happened value={refund.day} onChange={refund.setDay} placeholder={t("common.date")} invalid={tried && !!refund.dayError} />
          {tried && refund.dayError && <div className="invalid-feedback d-block">{t(refund.dayError)}</div>}
        </div>
      )}

      {words && (
        <div className={styles.note} role="status">
          {words}
        </div>
      )}
    </div>
  );
}

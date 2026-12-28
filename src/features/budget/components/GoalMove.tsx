import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { FormFeedback, Label } from "reactstrap";
import { useTranslation } from "react-i18next";
import { ActionButton } from "../../../shared/buttons";
import { DialogFooter } from "../../../shared/components/DialogFooter";
import { CheckLines, FormCheck, type CheckLine } from "../../../shared/components/FormCheck";
import { MoneyInput } from "../../../shared/components/MoneyInput";
import { RequiredMark } from "../../../shared/components/RequiredMark";
import { SkeletonRows } from "../../../shared/components/Skeletons";
import { useCurrencyConverter } from "../../../shared/hooks/useCurrencyConverter";
import type { InvestmentGoalWithStats } from "../../../shared/types/IndexTypes";
import { textKey } from "../../../shared/utils/cleanText";
import { round2 } from "../../../shared/utils/rounding";
import AccountPicker from "../../accounts/AccountPicker";
import { cardMoveLine } from "../../accounts/accountsUtils";
import { SpendNote } from "../../accounts/SpendNote";
import { periodLabel, spanOfKey } from "../../bills/billPeriodText";
import { previewRepayment } from "../../debts/debtsUtils";
import { repaymentLines } from "../../debts/repaymentLines";
import type { GoalEndRecords } from "../goalEnd";
import type { Place, PlaceKind } from "../goalElsewhere";
import { GoalOfDialog } from "./GoalOfDialog";
import { useMoveMoney } from "./useMoveMoney";
import styles from "./css/GoalEnd.module.css";

export const PLACE_ICONS: Record<PlaceKind, string> = { debt: "🤝", bill: "🧾", goal: "🎯", invest: "📈" };

export interface MovedMoney {
  records: GoalEndRecords;
  place: Place;
  /** What went there. */
  amount: number;
  /** The debt is paid off by it. */
  settles: boolean;
}

/**
 * A goal's money going to one place: from which card, and what the bill came to, only when not known already; then the
 * check, with what it does there, to the cards and to what is available. A step of `GoalEndModal`: `onStep` tells its rail
 * where this is, `foot` is where its footer goes.
 */
export function GoalMove({ goal, place, onBack, onSave, onClose, onStep, foot }: { goal: InvestmentGoalWithStats; place: Place; onBack: () => void; onSave: (moved: MovedMoney) => void; onClose: () => void; onStep: (step: "how" | "check") => void; foot: HTMLElement | null }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage ?? "en";
  const { format } = useCurrencyConverter();
  const move = useMoveMoney(goal, place);
  const { isLoading, own, share, records, before, after, spendable, spend, asksCard, asksPrice, cardMissing, priceError, ready, from, cardName } = move;
  const { total, given, left, added } = share;
  const asks = asksCard || asksPrice;
  const [opened, setStep] = useState<"how" | "check">();
  const [tried, setTried] = useState(false);
  const step = opened ?? (asksPrice || !ready ? "how" : "check");
  useEffect(() => onStep(step), [onStep, step]);

  const preview = useMemo(() => (place.kind === "debt" ? previewRepayment(place.debt, total, move.today) : undefined), [place, total, move.today]);
  /** An answer given stays on its step until «next», also when it is all that was missing. */
  const answer = <T,>(set: (value: T) => void) => (value: T) => {
    setStep("how");
    set(value);
  };
  const next = () => {
    setTried(true);
    if (ready) setStep("check");
  };
  const save = () => {
    if (!ready) {
      setTried(true);
      return setStep("how");
    }
    onSave({ records, place, amount: total, settles: !!preview?.settles });
  };

  /** What it does there. */
  const there = (): CheckLine[] => {
    if (place.kind === "debt") return preview ? repaymentLines(preview, format, t) : [];
    if (place.kind === "bill") return [{ label: t("bills.pay.willBill"), value: t("goalEnd.to.paid", { period: periodLabel(place.bill.frequency, spanOfKey(place.bill, place.next.periodKey), t, lang) }) }];
    const { totalSaved, remaining = 0 } = place.goal;
    return [{ label: place.name, value: `${format(totalSaved)} → ${format(round2(totalSaved + given))}`, tone: place.kind === "goal" && given >= remaining - 0.005 ? "income" : undefined }];
  };
  const moved = move.accounts.filter(({ id }) => before[id] !== undefined && (id === from || Math.abs(after[id] - before[id]) >= 0.005));
  const effects: CheckLine[] = [
    ...there(),
    ...moved.map(({ id, name }) => ({ label: name, ...cardMoveLine(before[id], after[id], format, t) })),
    ...(spendable ? [{ label: t("goalDelete.spendable"), value: Math.abs(spendable.after - spendable.before) < 0.005 ? t("goalEnd.to.same", { amount: format(spendable.after) }) : `${format(spendable.before)} → ${format(spendable.after)}` }] : []),
  ];

  /** Who gives back what they held: all of it, but for what goes on being held in the other goal. */
  const returned = useMemo(() => {
    const by = new Map<string, { who: string; amount: number; card?: string }>();
    for (const { data } of records.contributions) {
      if (!data.heldBy) continue;
      const key = textKey(data.heldBy);
      const row = by.get(key) ?? { who: data.heldBy, amount: 0, card: data.accountId };
      by.set(key, { ...row, amount: round2(row.amount + (data.contributionType === "withdrawal" ? data.amount : -data.amount)) });
    }
    return [...by.values()].filter((row) => row.amount > 0.005);
  }, [records]);
  const says = [
    t(`goalEnd.to.${place.kind}Note`, { name: place.name, amount: format(total) }),
    preview && preview.interest > 0.005 ? t("goalEnd.to.interestNote", { amount: format(preview.interest) }) : t(`goalEnd.to.${place.kind}Counts`),
    ...(added > 0.005 ? [t("goalEnd.to.addedNote", { given: format(given), added: format(added) })] : []),
    ...returned.map((row) => t("goalEnd.backHeld", { who: row.who, amount: format(row.amount), card: cardName(row.card) })),
    ...(place.kind === "goal" && moved.length === 0 ? [t("goalEnd.to.noCard")] : []),
  ];

  return (
    <>
      {isLoading && <SkeletonRows count={3} icon={false} />}

      {!isLoading && step === "how" && (
        <>
          <GoalOfDialog goal={{ name: place.name, icon: PLACE_ICONS[place.kind] }}>{t("goalEnd.to.has", { amount: format(own) })}</GoalOfDialog>
          <div className={styles.fields}>
            {asksCard && (
              <div>
                <Label className="small fw-medium">
                  {t("goalEnd.to.askCard")}
                  <RequiredMark />
                </Label>
                <AccountPicker value={from} onChoose={answer(move.setAccount)} income={false} invalid={tried && cardMissing} />
              </div>
            )}
            {asksPrice && (
              <div>
                <Label for="goal-move-price" className="small fw-medium">
                  {t("goalEnd.to.askPrice")}
                  <RequiredMark />
                </Label>
                <MoneyInput id="goal-move-price" required min={0} value={move.price} onChange={answer(move.setPrice)} invalid={tried && !!priceError} wrong={!!priceError}>
                  <FormFeedback>{priceError && t(priceError)}</FormFeedback>
                </MoneyInput>
              </div>
            )}
            {added > 0.005 && !priceError && <div className={styles.note}>{t("goalEnd.to.addedNote", { given: format(given), added: format(added) })}</div>}
            <SpendNote check={spend} onLeave={onClose} />
          </div>
        </>
      )}

      {!isLoading && step === "check" && (
        <FormCheck
          icon={PLACE_ICONS[place.kind]}
          title={place.name}
          meta={place.kind === "debt" && place.debt.person !== place.name ? place.debt.person : undefined}
          figure={format(total)}
          line={t("goalWizard.fromGoal", { name: goal.name })}
          rows={asksCard ? [{ step: "how" as const, title: cardName(from || undefined), sub: t("bills.clear.rowCardSub") }] : []}
          onGo={setStep}
        >
          <CheckLines
            title={t("goalEnd.to.sum")}
            onGo={asksPrice ? () => setStep("how") : undefined}
            lines={[
              { label: place.name, value: format(total) },
              ...(added > 0.005 ? [{ label: t("goalEnd.to.added"), value: `−${format(added)}` }] : []),
              ...(left > 0.005 ? [{ label: t("goalEnd.to.left"), value: format(left) }] : []),
              { label: t("goalEnd.to.total"), value: format(own), total: true },
            ]}
          />
          <CheckLines title={t("goalWizard.willHappen")} lines={effects} />
          <div className={styles.note}>{says.join(" ")}</div>
        </FormCheck>
      )}
      {foot &&
        createPortal(
          <DialogFooter
            back={
              <ActionButton intent="back" onClick={step === "check" && asks && opened ? () => setStep("how") : onBack}>
                ‹ {t("common.back")}
              </ActionButton>
            }
          >
            {step === "how" ? (
              <ActionButton intent="next" onClick={next} disabled={isLoading}>
                {t("common.next")} ›
              </ActionButton>
            ) : (
              <ActionButton intent="save" onClick={save} disabled={isLoading}>
                {t("common.save")}
              </ActionButton>
            )}
          </DialogFooter>,
          foot,
        )}
    </>
  );
}

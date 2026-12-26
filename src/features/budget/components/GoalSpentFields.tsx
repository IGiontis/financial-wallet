import { useState } from "react";
import { FormFeedback, Label } from "reactstrap";
import { useTranslation } from "react-i18next";
import { ActionButton } from "../../../shared/buttons";
import { ChoiceTiles } from "../../../shared/components/ChoiceTiles";
import { DateField } from "../../../shared/components/DateField";
import { MoneyInput } from "../../../shared/components/MoneyInput";
import { RequiredMark } from "../../../shared/components/RequiredMark";
import { SearchInput } from "../../../shared/components/SearchInput";
import { YesNoChoice } from "../../../shared/components/YesNoChoice";
import { useCurrencyConverter } from "../../../shared/hooks/useCurrencyConverter";
import { formatRecordDay } from "../../../shared/utils/dates";
import { round2 } from "../../../shared/utils/rounding";
import { matchesQuery } from "../../../shared/utils/search";
import AccountPicker from "../../accounts/AccountPicker";
import { SpendNote } from "../../accounts/SpendNote";
import { PayeeInput } from "../../transactions/components/PayeeInput";
import { usePayees } from "../../transactions/hooks/usePayees";
import { SpendCategory } from "./SpendCategory";
import { ME, type GoalSpent } from "./useGoalSpent";
import styles from "./css/GoalEnd.module.css";

/** How many of the expenses already written show before «more». */
const SHOWN = 8;

/** What an expense was for. Its own part, so the saved names are read only when it is asked. */
function WhatFor({ value, onChange, missing }: { value: string; onChange: (name: string) => void; missing: boolean }) {
  const { t } = useTranslation();
  const { payees } = usePayees();
  return (
    <div>
      <Label className="small fw-medium">
        {t("goalEnd.whatFor")}
        <RequiredMark />
      </Label>
      <PayeeInput required value={value} payees={payees} onChange={onChange} invalid={missing} placeholder={t("goalEnd.whatForExample")} />
      {missing && <div className="invalid-feedback d-block">{t("goalEnd.writeWhat")}</div>}
    </div>
  );
}

/** The questions of `useGoalSpent`: already written, or a new expense, and in words what the answers do to the money. */
export function GoalSpentFields({ spent, onLeave }: { spent: GoalSpent; /** Closes the dialog, on the way to a card's page. */ onLeave: () => void }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage ?? "en";
  const { format, convert } = useCurrencyConverter();
  const [query, setQuery] = useState("");
  const [all, setAll] = useState(false);
  const { goesOn, written, expenses, chosen, picked, asked, holding, byHolder, own, held, total, fromCard, from, spend, asksCard, tried } = spent;

  const found = expenses.filter((tx) => picked.includes(tx.id) || matchesQuery([tx.description, tx.notes ?? ""], query));
  const shown = all ? found : found.slice(0, SHOWN);
  const over = round2(total - own);
  const missing = (show: boolean, words: string) => tried && show && <div className="invalid-feedback d-block">{words}</div>;
  const heldWords = () => spent.heldLines().map(({ key, who, amount, card }) => t(`goalEnd.${key}`, { who, amount: format(amount), card }));
  const cardWords = () => (fromCard > 0.005 ? t("goalEnd.leaves", { amount: format(fromCard), card: spent.cardName(from) }) : t("goalEnd.leavesNothing"));

  /** One payment: what the goal pays of it, what it keeps, and what the card does. */
  const goesOnWords = () => {
    if (!spent.canSave) return [];
    const paid = round2(spent.payRecords().contributions.reduce((sum, c) => sum + c.data.amount, 0));
    const left = format(round2(own - paid));
    const before = written ? round2(chosen.reduce((sum, tx) => (spent.counted(tx) ? sum + Math.abs(tx.amount) : sum), 0)) : 0;
    const rest = round2(total - before - paid);
    return [
      paid > 0.005 ? t("goalEnd.goalPays", { amount: format(paid), left }) : before > 0.005 ? t("goalEnd.goalPaidBefore", { amount: format(before) }) : t("goalEnd.goalPaysNothing", { left }),
      ...(rest > 0.005 ? [t("goalEnd.cardPays", { amount: format(rest) })] : []),
      ...(written ? heldWords() : [cardWords()]),
    ];
  };
  const closingWords = () => [
    written ? t(held > 0.005 ? "goalEnd.paidByGoalHeld" : "goalEnd.paidByGoal", { amount: format(Math.min(total, own)) }) : cardWords(),
    ...(held > 0.005 && !written && fromCard > 0.005 ? [t("goalEnd.heldPart", { amount: format(Math.min(held, total)) })] : []),
    ...heldWords(),
    ...(over < -0.005 ? [t("goalEnd.under", { amount: format(-over) })] : []),
    ...(over > 0.005 ? [t("goalEnd.over", { amount: format(over) })] : []),
  ];
  const says = total > 0.005 && !spend.blocked && (written || !asksCard || from) ? (goesOn ? goesOnWords() : closingWords()).join(" ") : "";

  return (
    <div className={styles.fields}>
      {!spent.part && <div>
        <YesNoChoice
          question={t("goalEnd.askWritten")}
          required
          value={written}
          onChange={(yes) => {
            spent.setWritten(yes);
            spent.setTried(false);
          }}
          className="mb-0"
        />
        {missing(written === undefined, t("goalEnd.pickYesNo"))}
      </div>}

      {written === true && (
        <div>
          <Label className="small fw-medium">
            {t("goalEnd.which")}
            <RequiredMark />
          </Label>
          {expenses.length > SHOWN && <SearchInput value={query} onChange={setQuery} placeholder={t("common.search")} block />}
          <div className="mt-2">
            <ChoiceTiles
              label={t("goalEnd.which")}
              values={picked}
              onPick={(id) => spent.setPicked(picked.includes(id) ? picked.filter((p) => p !== id) : [...picked, id])}
              choices={shown.map((tx) => ({ key: tx.id, title: tx.description || "—", hint: formatRecordDay(tx.date, lang), side: format(Math.abs(tx.amount)) }))}
            />
          </div>
          {found.length === 0 && <p className="small text-body-secondary mb-0">{t("goalEnd.noExpenses")}</p>}
          {!all && found.length > SHOWN && (
            <button type="button" className="btn btn-link btn-sm px-0 mt-1" onClick={() => setAll(true)}>
              {t("goalEnd.more", { count: found.length - SHOWN })}
            </button>
          )}
          {missing(chosen.length === 0, t("goalEnd.pickOne"))}
        </div>
      )}

      {written === true &&
        asked.map((tx) => (
          <div key={tx.id}>
            <YesNoChoice
              question={t("goalEnd.askHolder", { name: tx.description || "—", amount: format(Math.abs(tx.amount)), who: holding.holders.map((h) => h.name).join(", ") })}
              required
              value={byHolder[tx.id]}
              onChange={(yes) => spent.setByHolder({ ...byHolder, [tx.id]: yes })}
              noLabel={t("goalEnd.noByCard", { card: spent.cardName(tx.accountId) })}
              className="mb-0"
            />
            {missing(byHolder[tx.id] === undefined, t("goalEnd.pickYesNo"))}
          </div>
        ))}

      {written === false && (
        <>
          {goesOn && !spent.part && <WhatFor value={spent.what} onChange={spent.setWhat} missing={tried && !spent.what.trim()} />}
          {spent.asksPayer && (
            <div>
              <Label className="small fw-medium">
                {t("goalEnd.whoPaid")}
                <RequiredMark />
              </Label>
              <ChoiceTiles
                label={t("goalEnd.whoPaid")}
                value={spent.payer ?? null}
                onPick={spent.setPayer}
                choices={[{ key: ME, title: t("goalEnd.iPaid"), hint: t("goalEnd.iPaidHint") }, ...holding.holders.map((h) => ({ key: h.name, title: h.name, hint: t("goalEnd.theyPaidHint", { amount: format(h.amount) }) }))]}
              />
              {missing(spent.payer === undefined, t("goalEnd.pickWho"))}
            </div>
          )}
          {asksCard && (
            <div>
              <Label className="small fw-medium">
                {t("goalEnd.paidFrom")}
                <RequiredMark />
              </Label>
              <AccountPicker value={spent.account} onChoose={spent.setAccount} income={false} invalid={tried} />
            </div>
          )}
          <div className={styles.pair}>
            <div>
              <Label className="small fw-medium">
                {t("common.date")}
                <RequiredMark />
              </Label>
              <DateField happened value={spent.day} onChange={spent.setDay} placeholder={t("common.date")} invalid={tried && !!spent.dayError} />
              {missing(!!spent.dayError, spent.dayError ? t(spent.dayError) : "")}
            </div>
            <div>
              <Label for="goal-end-price" className="small fw-medium">
                {t("goalEnd.price")}
                <RequiredMark />
              </Label>
              <MoneyInput id="goal-end-price" required min={0} value={spent.price} onChange={spent.setPrice} invalid={tried && !!spent.priceError}>
                <FormFeedback>{spent.priceError && t(spent.priceError.key, { amount: format(spent.priceError.amount ?? 0) })}</FormFeedback>
              </MoneyInput>
            </div>
          </div>
          <div>
            {!goesOn && (
              <ActionButton type="button" size="sm" intent="secondary" onClick={() => spent.setPrice(String(round2(convert(own))))}>
                {t("goalEnd.asMuch", { amount: format(own) })}
              </ActionButton>
            )}
            <SpendCategory value={spent.category} onChange={spent.setCategory} categories={spent.categories} transactions={spent.transactions} />
          </div>
          <SpendNote check={spend} onLeave={onLeave} />
        </>
      )}

      {/* A part's payment starts as a new expense; one already written is a tap away. */}
      {spent.part && (
        <button
          type="button"
          className="btn btn-link btn-sm p-0 text-start"
          onClick={() => {
            spent.setWritten(!written);
            spent.setTried(false);
          }}
        >
          {t(written ? "goals.partPay.asNew" : "goals.partPay.asWritten")}
        </button>
      )}

      {says && (
        <div className={styles.note} role="status">
          {says}
        </div>
      )}
    </div>
  );
}

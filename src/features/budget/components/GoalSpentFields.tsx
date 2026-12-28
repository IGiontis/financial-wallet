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
import { formatDay } from "../../../shared/utils/dates";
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
      <PayeeInput required value={value} payees={payees} onChange={onChange} error={missing && t("goalEnd.writeWhat")} placeholder={t("goalEnd.whatForExample")} />
    </div>
  );
}

/** The questions of `useGoalSpent`: already written, or a new expense. What the answers do to the money, the form's check says. */
export function GoalSpentFields({ spent, onLeave }: { spent: GoalSpent; /** Closes the dialog, on the way to a card's page. */ onLeave: () => void }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage ?? "en";
  const { format, convert } = useCurrencyConverter();
  const [query, setQuery] = useState("");
  const [all, setAll] = useState(false);
  const { goesOn, written, expenses, chosen, picked, asked, holding, byHolder, own, spend, asksCard, tried } = spent;

  const found = expenses.filter((tx) => picked.includes(tx.id) || matchesQuery([tx.description, tx.notes ?? ""], query));
  const shown = all ? found : found.slice(0, SHOWN);
  const missing = (show: boolean, words: string) => tried && show && <div className="invalid-feedback d-block">{words}</div>;

  return (
    <div className={styles.fields}>
      <div>
        <YesNoChoice
          question={t("goalEnd.askWritten")}
          required
          value={written}
          onChange={(yes) => {
            spent.setWritten(yes);
            spent.setTried(false);
          }}
          yesHint={t("goalEnd.writtenHint")}
          noHint={t("goalEnd.newHint")}
          className="mb-0"
        />
        {missing(written === undefined, t("goalEnd.pickYesNo"))}
      </div>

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
              choices={shown.map((tx) => ({ key: tx.id, title: tx.description || "—", hint: [formatDay(tx.date, lang), spent.partOf(tx) && t("goals.partPay.inPart", { name: spent.partOf(tx) })].filter(Boolean).join(" · "), side: format(Math.abs(tx.amount)) }))}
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
              <MoneyInput id="goal-end-price" required min={0} value={spent.price} onChange={spent.setPrice} invalid={tried && !!spent.priceError} wrong={!!spent.priceError}>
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

      {spent.part && written !== undefined && (
        <div>
          <YesNoChoice
            question={t("goals.partPay.askWhole", { name: spent.part.label })}
            required
            value={spent.whole}
            onChange={spent.setWhole}
            yesHint={t("goals.partPay.wholeHint")}
            noHint={t("goals.partPay.someHint")}
            className="mb-0"
          />
          {missing(spent.whole === undefined, t("goalEnd.pickYesNo"))}
        </div>
      )}
    </div>
  );
}

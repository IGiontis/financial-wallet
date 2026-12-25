import { lazy, Suspense, useMemo, useState } from "react";
import { FormFeedback, Label, Modal, ModalBody, ModalHeader } from "reactstrap";
import { toast } from "react-toastify";
import { useTranslation } from "react-i18next";
import { ActionButton } from "../../../shared/buttons";
import { ChoiceTiles } from "../../../shared/components/ChoiceTiles";
import { DateField } from "../../../shared/components/DateField";
import { DialogFooter } from "../../../shared/components/DialogFooter";
import { FORM_MODAL, moneyToneHead } from "../../../shared/components/formModal";
import { MoneyInput } from "../../../shared/components/MoneyInput";
import { RequiredMark } from "../../../shared/components/RequiredMark";
import { SearchInput } from "../../../shared/components/SearchInput";
import { SkeletonRows } from "../../../shared/components/Skeletons";
import { YesNoChoice } from "../../../shared/components/YesNoChoice";
import { celebrateSave } from "../../../shared/feedback/saveFeedback";
import { useCurrencyConverter } from "../../../shared/hooks/useCurrencyConverter";
import type { InvestmentGoalWithStats, UpdateInvestmentGoalDTO } from "../../../shared/types/IndexTypes";
import { formatRecordDay, happenedDayError, parseISODay, toISODay } from "../../../shared/utils/dates";
import { round2 } from "../../../shared/utils/rounding";
import { matchesQuery } from "../../../shared/utils/search";
import { saveWithoutWaiting } from "../../../shared/utils/saveWithoutWaiting";
import AccountPicker from "../../accounts/AccountPicker";
import { accountMissing, chosenAccount, mainAccount } from "../../accounts/accountsUtils";
import { SpendNote } from "../../accounts/SpendNote";
import { useMoneyAccounts } from "../../accounts/useMoneyAccounts";
import { useSpendCheck } from "../../accounts/useSpendCheck";
import { useRecordLocks } from "../../transactions/hooks/useRecordLocks";
import { useCategories } from "../../transactions/hooks/useTransactions";
import { goalSpendCategoryId } from "../goalCategory";
import { goalEndRecords, payableExpenses, type GoalEndAnswer } from "../goalEnd";
import { goalHolding, ownSaved } from "../goalHolding";
import { useEndGoal, useUpdateGoal } from "../useInvestments";
import { newDocId } from "../../../firebase/firestore";
import { SpendCategory } from "./SpendCategory";
import styles from "./css/GoalEnd.module.css";

const EditGoalModal = lazy(() => import("../EditGoalModal"));

type View = "ask" | "spent" | "keep" | "back" | "raise";

/** How many of the expenses already written show before «more». */
const SHOWN = 8;

/**
 * A goal that filled — or that its owner calls done — asks what becomes of the
 * money (DECISIONS `[goal:done]`): spent (a new expense, or ones already
 * written), staying put, or available again. Only the user's own money: what
 * someone else paid was spent the day they paid.
 *
 * Closing it, or «not yet», writes nothing: the card keeps a button for it.
 */
export function GoalEndModal({ goal, onClose }: { goal: InvestmentGoalWithStats; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage ?? "en";
  const { format, convert, convertToBase, baseCurrency, displayCurrency } = useCurrencyConverter();
  const toBase = (n: number) => (baseCurrency === displayCurrency ? n : convertToBase(n));
  const { accounts, latest, transactions, isLoading } = useMoneyAccounts();
  const { data: categories = [] } = useCategories();
  const lockOf = useRecordLocks(true);
  const endGoal = useEndGoal();
  const updateGoal = useUpdateGoal();

  const [view, setView] = useState<View>("ask");
  const [written, setWritten] = useState<boolean>();
  const [picked, setPicked] = useState<string[]>([]);
  /** Per expense on another card than a holder's: did the money they held pay it? */
  const [byHolder, setByHolder] = useState<Record<string, boolean>>({});
  const [query, setQuery] = useState("");
  const [all, setAll] = useState(false);
  const [account, setAccount] = useState("");
  const [day, setDay] = useState(() => toISODay(new Date()));
  const [price, setPrice] = useState("");
  const [pickedCategory, setPickedCategory] = useState("");
  const [tried, setTried] = useState(false);

  const own = ownSaved(goal);
  const holding = useMemo(() => goalHolding(goal, transactions), [goal, transactions]);
  const held = round2(own - holding.inBanks);
  const category = pickedCategory || goalSpendCategoryId(goal, categories);
  const from = chosenAccount(accounts, account);
  const cardOf = (id: string | undefined) => accounts.find((a) => a.id === id) ?? mainAccount(accounts);
  const cardName = (id: string | undefined) => cardOf(id)?.name ?? t("accounts.noCard");

  // ── Spent: written now, or already ──
  const typed = parseFloat(price);
  const paidNow = Number.isFinite(typed) ? round2(toBase(typed)) : 0;
  const expenses = useMemo(() => payableExpenses(transactions, (tx) => !!lockOf(tx).lock), [transactions, lockOf]);
  const chosen = expenses.filter((tx) => picked.includes(tx.id));
  // On the holder's own card it comes to the same either way; on another, only the user knows.
  const asked = chosen.filter((tx) => holding.holders.some((h) => cardOf(h.accountId)?.id !== cardOf(tx.accountId)?.id));
  const answered = asked.every((tx) => byHolder[tx.id] !== undefined);
  const total = written ? round2(chosen.reduce((sum, tx) => sum + Math.abs(tx.amount), 0)) : paidNow;
  const over = round2(total - own);
  // What someone held left its card already: a card is asked only for the rest.
  const fromCard = written === false ? round2(Math.max(paidNow - held, 0)) : 0;
  const asksCard = written === false && accounts.length > 0 && (holding.inBanks > 0.005 || fromCard > 0.005);
  const when = parseISODay(day);
  const dayError = happenedDayError(day);
  const spend = useSpendCheck(asksCard ? from : undefined, fromCard, { day: when });
  const priceError = !Number.isFinite(typed) || typed <= 0 ? t("goalEnd.writePrice") : typed > 10_000_000 ? t("validation.amountTooLarge") : undefined;
  const canSave =
    written === undefined ? false : written ? chosen.length > 0 && answered : !!when && !dayError && !priceError && !!category && !spend.blocked && !(asksCard && accountMissing(accounts, account));

  const found = expenses.filter((tx) => picked.includes(tx.id) || matchesQuery([tx.description, tx.notes ?? ""], query));
  const shown = all ? found : found.slice(0, SHOWN);

  const today = () => parseISODay(toISODay(new Date()))!;
  const asWritten = (): GoalEndAnswer => ({ how: "written", date: today(), expenses: chosen, byCard: asked.filter((tx) => byHolder[tx.id] === false).map((tx) => tx.id) });
  const recordsFor = (answer: GoalEndAnswer) => {
    const words = { spent: t("goalEnd.noteSpent"), back: t("goalEnd.noteBack"), fromGoal: t("goalWizard.fromGoal", { name: goal.name }) };
    return goalEndRecords(goal, transactions, answer, words, () => newDocId("transactions"), latest?.at);
  };

  /** What someone held, card by card: what paid an expense there, and what comes back to the card it left. */
  const heldLines = () => {
    const answer = asWritten();
    if (answer.how !== "written" || chosen.length === 0 || !answered || held <= 0.005) return [];
    const lines = new Map<string, { key: "heldPaid" | "heldCounted"; who: string; card: string; amount: number }>();
    for (const { data } of recordsFor(answer).transactions) {
      if (!data.heldBy) continue;
      const key = data.paidExpenseId && !answer.byCard?.includes(data.paidExpenseId) ? "heldPaid" : "heldCounted";
      const card = cardName(data.accountId);
      const at = [key, data.heldBy, card].join("|");
      lines.set(at, { key, who: data.heldBy, card, amount: round2((lines.get(at)?.amount ?? 0) + data.amount) });
    }
    return [...lines.values()];
  };

  const save = (answer: GoalEndAnswer) => {
    const records = recordsFor(answer);
    void saveWithoutWaiting(endGoal, { goalId: goal.id, records }, () => toast.error(t("goalEnd.failed")), [["investmentGoals", goal.id]]);
    toast.success(
      answer.how === "back" ? t("goalEnd.doneBack", { amount: format(own) }) : answer.how === "written" ? t("goalEnd.doneWritten", { name: goal.name }) : t("goalEnd.doneSpent", { amount: format(records.ended.spent), name: goal.name }),
    );
    celebrateSave({ kind: "edit", collection: "investmentGoals", id: goal.id });
    onClose();
  };

  const submit = () => {
    if (view === "back") return save({ how: "back", date: today() });
    if (!canSave) return setTried(true);
    save(written ? asWritten() : { how: "spent", date: when!, amount: paidNow, accountId: from || undefined, categoryId: category });
  };

  const back = () => {
    setTried(false);
    setView("ask");
  };

  if (view === "raise") {
    return (
      <Suspense fallback={null}>
        <EditGoalModal
          goal={goal}
          isOpen
          startAt="target"
          onClose={onClose}
          onSubmit={(goalId: string, data: UpdateInvestmentGoalDTO) => saveWithoutWaiting(updateGoal, { goalId, data }, () => toast.error(t("goals.updateFailed")), [["investmentGoals", goalId]])}
        />
      </Suspense>
    );
  }

  const full = goal.isCompleted;
  const title = view === "spent" ? t("goalEnd.spent") : view === "keep" ? t("goalEnd.keep") : view === "back" ? t("goalEnd.back") : t(full ? "goalEnd.titleFull" : "goalEnd.title");
  const missing = (show: boolean, words: string) => tried && show && <div className="invalid-feedback d-block">{words}</div>;

  return (
    <Modal {...FORM_MODAL} isOpen toggle={onClose} centered scrollable>
      <ModalHeader className={moneyToneHead("goal")} toggle={onClose}>
        {title}
      </ModalHeader>
      <ModalBody>
        <div className={styles.goal}>
          <span className={styles.goalIcon} aria-hidden>
            {goal.icon ?? "🎯"}
          </span>
          <span className={styles.goalWords}>
            <strong>{goal.name}</strong>
            <span>{goal.totalCovered ? t("goalEnd.savedCovered", { amount: format(own), covered: format(goal.totalCovered) }) : t("goalEnd.saved", { amount: format(own) })}</span>
          </span>
        </div>

        {view === "ask" && (
          <>
            <p className={styles.ask}>{t("goalEnd.ask")}</p>
            <ChoiceTiles
              label={t("goalEnd.ask")}
              onOpen={setView}
              choices={[
                { key: "spent" as View, icon: "💳", title: t("goalEnd.spent"), hint: t("goalEnd.spentHint") },
                ...(full ? [{ key: "keep" as View, icon: "⏳", title: t("goalEnd.keep"), hint: t("goalEnd.keepHint") }] : []),
                { key: "back" as View, icon: "↩️", title: t("goalEnd.back"), hint: t("goalEnd.backHint") },
              ]}
            />
          </>
        )}

        {view === "keep" && (
          <ChoiceTiles
            label={t("goalEnd.keep")}
            onOpen={(key: "later" | "raise") => (key === "later" ? onClose() : setView("raise"))}
            choices={[
              { key: "later", icon: "⏳", title: t("goalEnd.later"), hint: t("goalEnd.laterHint") },
              { key: "raise", icon: "⬆️", title: t("goalEnd.raise"), hint: t("goalEnd.raiseHint") },
            ]}
          />
        )}

        {(view === "spent" || view === "back") && isLoading && <SkeletonRows count={3} icon={false} />}

        {view === "spent" && !isLoading && (
          <div className={styles.fields}>
            <div>
              <YesNoChoice
                question={t("goalEnd.askWritten")}
                required
                value={written}
                onChange={(yes) => {
                  setWritten(yes);
                  setTried(false);
                }}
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
                    onPick={(id) => setPicked(picked.includes(id) ? picked.filter((p) => p !== id) : [...picked, id])}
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
                    onChange={(yes) => setByHolder({ ...byHolder, [tx.id]: yes })}
                    noLabel={t("goalEnd.noByCard", { card: cardName(tx.accountId) })}
                    className="mb-0"
                  />
                  {missing(byHolder[tx.id] === undefined, t("goalEnd.pickYesNo"))}
                </div>
              ))}

            {written === false && (
              <>
                {asksCard && (
                  <div>
                    <Label className="small fw-medium">
                      {t("goalEnd.paidFrom")}
                      <RequiredMark />
                    </Label>
                    <AccountPicker value={account} onChoose={setAccount} income={false} invalid={tried} />
                  </div>
                )}
                <div className={styles.pair}>
                  <div>
                    <Label className="small fw-medium">
                      {t("common.date")}
                      <RequiredMark />
                    </Label>
                    <DateField happened value={day} onChange={setDay} placeholder={t("common.date")} invalid={tried && !!dayError} />
                    {missing(!!dayError, dayError ? t(dayError) : "")}
                  </div>
                  <div>
                    <Label for="goal-end-price" className="small fw-medium">
                      {t("goalEnd.price")}
                      <RequiredMark />
                    </Label>
                    <MoneyInput id="goal-end-price" required min={0} value={price} onChange={setPrice} invalid={tried && !!priceError}>
                      <FormFeedback>{priceError}</FormFeedback>
                    </MoneyInput>
                  </div>
                </div>
                <div>
                  <ActionButton type="button" size="sm" intent="secondary" onClick={() => setPrice(String(round2(convert(own))))}>
                    {t("goalEnd.asMuch", { amount: format(own) })}
                  </ActionButton>
                  <SpendCategory value={category} onChange={setPickedCategory} categories={categories} transactions={transactions} />
                </div>
                <SpendNote check={spend} onLeave={onClose} />
              </>
            )}

            {total > 0.005 && !spend.blocked && (written || !asksCard || from) && (
              <div className={styles.note} role="status">
                {written ? t(held > 0.005 ? "goalEnd.paidByGoalHeld" : "goalEnd.paidByGoal", { amount: format(Math.min(total, own)) }) : fromCard > 0.005 ? t("goalEnd.leaves", { amount: format(fromCard), card: cardName(from) }) : t("goalEnd.leavesNothing")}
                {held > 0.005 && !written && fromCard > 0.005 && ` ${t("goalEnd.heldPart", { amount: format(Math.min(held, total)) })}`}
                {written && heldLines().map(({ key, who, amount, card }) => ` ${t(`goalEnd.${key}`, { who, amount: format(amount), card })}`)}
                {over < -0.005 && ` ${t("goalEnd.under", { amount: format(-over) })}`}
                {over > 0.005 && ` ${t("goalEnd.over", { amount: format(over) })}`}
              </div>
            )}
          </div>
        )}

        {view === "back" && !isLoading && (
          <div className={styles.note}>
            {holding.inBanks > 0.005 && <p className="mb-1">{t("goalEnd.backBank", { amount: format(holding.inBanks) })}</p>}
            {holding.holders.map((h) => (
              <p key={h.name} className="mb-1">
                {t("goalEnd.backHeld", { who: h.name, amount: format(h.amount), card: cardName(h.accountId) })}
              </p>
            ))}
            <p className="mb-0">{t("goalEnd.backStays")}</p>
          </div>
        )}
      </ModalBody>
      <DialogFooter
        back={
          view === "ask" ? (
            <ActionButton intent="cancel" onClick={onClose}>
              {t(full ? "goalEnd.notYet" : "common.cancel")}
            </ActionButton>
          ) : (
            <ActionButton intent="back" onClick={back}>
              ‹ {t("common.back")}
            </ActionButton>
          )
        }
      >
        {(view === "spent" || view === "back") && (
          <ActionButton intent="save" onClick={submit} disabled={isLoading || spend.blocked}>
            {t(view === "back" ? "goalEnd.confirmBack" : "common.save")}
          </ActionButton>
        )}
      </DialogFooter>
    </Modal>
  );
}

export default GoalEndModal;

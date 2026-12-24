import { useState } from "react";
import { FormFeedback, FormGroup, Input, Label, Modal, ModalBody, ModalHeader } from "reactstrap";
import { ActionButton } from "../../shared/buttons";
import { useTranslation } from "react-i18next";
import segmented from "../../shared/css/Segmented.module.css";
import { useOfflineGuard } from "../../shared/hooks/useOfflineGuard";
import { parseAmount, type MoneyAccount, type MoneyAccountKind } from "./accountsUtils";
import { BankCard } from "./BankCard";
import { CARD_COLORS, CARD_FINISH, type CardColor } from "./accountTones";
import styles from "./css/AccountsPage.module.css";
import wiz from "../../shared/css/Wizard.module.css";
import { DeleteButton } from "../../shared/components/DeleteButton";
import { FORM_MODAL } from "../../shared/components/formModal";
import { DialogFooter } from "../../shared/components/DialogFooter";
import { YesNoChoice } from "../../shared/components/YesNoChoice";
import { WizardSteps } from "../transactions/components/WizardSteps";
import { useCurrencyConverter } from "../../shared/hooks/useCurrencyConverter";
import { useStepTried } from "../../shared/hooks/useStepTried";
import { useCachedWorkspaceList } from "../../shared/hooks/useCachedList";
import { ACCOUNTS_KEY } from "./accountsUtils";
import { matchNameIn } from "../../shared/utils/nameMatch";
import { NameCheck } from "../../shared/components/NameCheck";
import { typedBlur } from "../../shared/utils/typedBlur";
import { RequiredMark } from "../../shared/components/RequiredMark";
import { MoneyInput } from "../../shared/components/MoneyInput";
import { useFormChanged } from "../../shared/hooks/useFormChanged";
import { UnchangedHint } from "../../shared/components/UnchangedHint";

export interface AccountDraft {
  name: string;
  kind: MoneyAccountKind;
  /** A bank that can go below zero (R16); cash never asks. */
  belowZero?: boolean;
  /** How far below zero, as a positive figure; none = no limit known. */
  belowZeroLimit?: number;
  /** Only when adding: what it holds now. */
  amount?: number;
  /** A bank's card finish. */
  color?: CardColor;
}

const STEPS = ["what", "details", "review"] as const;
type Step = (typeof STEPS)[number];

/**
 * Adding an account, or renaming, retyping or removing one — as a short
 * wizard like every other add / edit form: «Τι» (bank or cash, and its name)
 * → «Στοιχεία» (a bank's finish, what a new one holds, whether it can go below
 * zero and how far — R16, in place of the old «κύρια τράπεζα;»)
 * → «Έλεγχος», whose rows jump back. Save only on the review.
 *
 * A new account asks for what it holds today and joins without a difference —
 * the money was already yours, only not listed. Removing one takes it out of
 * every past reading too, as if it had never been listed; the confirmation
 * says so, since that changes the history on the page.
 */
export default function AccountModal({
  account,
  defaultColor,
  baseCurrency,
  onSave,
  onDelete,
  onClose,
}: {
  account?: MoneyAccount;
  /** The finish the card has now, or would get. */
  defaultColor?: CardColor | "cash";
  baseCurrency: string;
  onSave: (draft: AccountDraft) => void;
  onDelete?: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const deleteGuard = useOfflineGuard("delete");
  const [step, setStep] = useState<Step>("what");
  const [name, setName] = useState(account?.name ?? "");
  const [kind, setKind] = useState<MoneyAccountKind>(account?.kind ?? "bank");
  // «Can it go below zero?» (R16, owner's «Β», 2026-12-08): unanswered until
  // answered — no prefill, and never a pre-picked answer about money going out.
  // A card from before the question shows it unanswered too.
  const [belowZero, setBelowZero] = useState<boolean | undefined>(account?.belowZero);
  const [limitText, setLimitText] = useState(account?.belowZeroLimit !== undefined ? String(account.belowZeroLimit) : "");
  const [color, setColor] = useState<CardColor>(defaultColor && defaultColor !== "cash" ? defaultColor : "blue");
  const [amount, setAmount] = useState("");
  const [confirming, setConfirming] = useState(false);
  const { tried: triedOn, mark: markTried } = useStepTried<Step>();
  const touched = triedOn(step);
  const { format: formatCurrency } = useCurrencyConverter();

  const value = parseAmount(amount);
  // Two cards with one name can't be told apart in any picker: refused. A
  // similar one is only pointed out. From the list already held (no read).
  const otherNames = useCachedWorkspaceList<MoneyAccount>(ACCOUNTS_KEY)
    .filter((a) => !!a && typeof a.name === "string" && a.id !== account?.id)
    .map((a) => a.name);
  const nameMatch = matchNameIn(name, otherNames);
  const [nameBlurred, setNameBlurred] = useState(false);
  const nameOk = name.trim().length > 0 && nameMatch?.kind !== "same";
  const amountOk = !!account || value !== undefined;
  const limit = parseAmount(limitText);
  // The limit is optional; typed, it must be a figure above zero.
  const limitOk = limitText.trim() === "" || (limit !== undefined && limit > 0);
  const belowZeroOk = kind !== "bank" || (belowZero !== undefined && (!belowZero || limitOk));
  const storedLimit = kind === "bank" && belowZero && limitText.trim() !== "" && limit !== undefined ? Math.round(limit * 100) / 100 : undefined;
  const index = STEPS.indexOf(step);
  // «No change, no Save»: an edit with nothing changed writes nothing — Save
  // waits for a change (`useFormChanged`; a finish only counts on a bank card).
  const openedColor = defaultColor && defaultColor !== "cash" ? defaultColor : "blue";
  const { unchanged } = useFormChanged(
    account ? { name: account.name, kind: account.kind, color: account.kind === "bank" ? openedColor : undefined, belowZero: account.kind === "bank" ? account.belowZero : undefined, limit: account.kind === "bank" && account.belowZero ? account.belowZeroLimit : undefined } : undefined,
    { name, kind, color: kind === "bank" ? color : undefined, belowZero: kind === "bank" ? belowZero : undefined, limit: storedLimit },
  );

  // Forward only past what is filled in; back is always free.
  const goTo = (target: Step) => {
    const to = STEPS.indexOf(target);
    if (to > 0 && !nameOk) {
      markTried("what");
      setStep("what");
      return;
    }
    if (to > 1 && (!amountOk || !belowZeroOk)) {
      markTried("details");
      setStep("details");
      return;
    }
    setStep(target);
  };

  const save = () => {
    if (!nameOk) markTried("what");
    if (!amountOk || !belowZeroOk) markTried("details");
    if (!nameOk || !amountOk || !belowZeroOk) return;
    onSave({
      name: name.trim(),
      kind,
      amount: account ? undefined : value,
      color: kind === "bank" ? color : undefined,
      ...(kind === "bank" ? { belowZero: !!belowZero, ...(storedLimit !== undefined ? { belowZeroLimit: storedLimit } : {}) } : {}),
    });
  };

  const shownName = name.trim() || (kind === "bank" ? t("accounts.namePlaceholderBank") : t("accounts.kindCash"));
  const rows: { step: Step; label: string; value: string }[] = [
    { step: "what", label: t("accounts.kind"), value: kind === "bank" ? t("accounts.kindBank") : t("accounts.kindCash") },
    { step: "what", label: t("accounts.name"), value: name.trim() || "—" },
    ...(kind === "bank" ? [{ step: "details" as Step, label: t("accounts.cardColor"), value: t(`accounts.color.${color}`) }] : []),
    ...(!account ? [{ step: "details" as Step, label: t("accounts.holdsNow"), value: value !== undefined ? formatCurrency(value) : "—" }] : []),
    ...(kind === "bank"
      ? [{ step: "details" as Step, label: t("accounts.belowZeroRow"), value: belowZero === undefined ? "—" : !belowZero ? t("common.no") : storedLimit !== undefined ? t("accounts.belowZeroYesLimit", { limit: formatCurrency(storedLimit) }) : t("accounts.belowZeroYesNoLimit") }]
      : []),
  ];

  // No `fullscreen="sm"`: it was the only dialog in the app that took the
  // whole phone screen, which read as a bug beside every other form (owner,
  // 2026-11-24). A short form sits in the middle like all the rest.
  return (
    <Modal {...FORM_MODAL} isOpen toggle={onClose} centered scrollable>
      <ModalHeader toggle={onClose}>{account ? t("accounts.editTitle") : t("accounts.addTitle")}</ModalHeader>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (step === "review") {
            if (!unchanged) save();
          }
          else goTo(STEPS[index + 1]);
        }}
      >
        <ModalBody>
          <WizardSteps steps={STEPS} current={step} onGo={goTo} label={(s) => t(`accounts.wizard.step_${s}`)} open={!!account} large />

          {step === "what" && (
            <>
              <div className={`${segmented.group} ${segmented.even} mb-3`} role="group" aria-label={t("accounts.kind")}>
                {(["bank", "cash"] as const).map((k) => (
                  <button key={k} type="button" className={`${segmented.item} ${kind === k ? segmented.active : ""}`} aria-pressed={kind === k} onClick={() => setKind(k)}>
                    {k === "bank" ? `🏦 ${t("accounts.kindBank")}` : `👛 ${t("accounts.kindCash")}`}
                  </button>
                ))}
              </div>
              <FormGroup className="mb-0">
                <Label for="account-name" className="small fw-medium">
                  {t("accounts.name")}
                  <RequiredMark />
                </Label>
                <Input
                  id="account-name"
                  aria-required
                  value={name}
                  placeholder={kind === "bank" ? t("accounts.namePlaceholderBank") : t("accounts.kindCash")}
                  invalid={touched && !nameOk}
                  onChange={(e) => setName(e.target.value)}
                  onBlur={typedBlur(() => setNameBlurred(true))}
                  maxLength={40}
                />
                <NameCheck match={nameMatch?.kind === "same" && !touched && !nameBlurred ? null : nameMatch} />
              </FormGroup>
            </>
          )}

          {step === "details" && (
            <>
              {/* The card as it will look — a bank's finish is chosen here. */}
              <div className="d-flex gap-3 align-items-center mb-3 flex-wrap">
                <div style={{ width: 150 }}>
                  <BankCard name={shownName} kind={kind} finish={kind === "cash" ? "cash" : color} amount={value !== undefined ? String(value) : undefined} />
                </div>
                {kind === "bank" && (
                  <div>
                    <div className="small fw-medium mb-2">{t("accounts.cardColor")}</div>
                    <div className={styles.swatches} role="group" aria-label={t("accounts.cardColor")}>
                      {CARD_COLORS.map((c) => (
                        <button
                          key={c}
                          type="button"
                          className={styles.swatch}
                          style={{ ["--card" as string]: CARD_FINISH[c].background }}
                          aria-pressed={color === c}
                          aria-label={t(`accounts.color.${c}`)}
                          onClick={() => setColor(c)}
                        />
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {!account && (
                <FormGroup>
                  <Label for="account-amount" className="small fw-medium">
                    {t("accounts.holdsNow")}
                    <RequiredMark />
                  </Label>
                  <MoneyInput id="account-amount" required type="text" currency={baseCurrency} value={amount} invalid={touched && !amountOk} onChange={setAmount}>
                    <FormFeedback>{t("accounts.wizard.amountNeeded")}</FormFeedback>
                  </MoneyInput>
                  <div className="form-text">{t("accounts.holdsNowHint")}</div>
                </FormGroup>
              )}

              {/* A card only — cash is never below zero. Two tiles, not a switch; «Ναι»
                  reveals the optional limit in the same step (R16, owner's «Β»). */}
              {kind === "bank" && (
                <>
                  <YesNoChoice required question={t("accounts.belowZeroQuestion")} value={belowZero} onChange={setBelowZero} yesHint={t("accounts.belowZeroYesHint")} noHint={t("accounts.belowZeroNoHint")} className="mb-0">
                    <FormGroup className="mt-3 mb-0">
                      <Label for="account-below-limit" className="small fw-medium">
                        {t("accounts.belowZeroLimit")}
                      </Label>
                      <MoneyInput id="account-below-limit" type="text" currency={baseCurrency} value={limitText} invalid={!limitOk} onChange={setLimitText}>
                        <FormFeedback>{t("accounts.belowZeroLimitBad")}</FormFeedback>
                      </MoneyInput>
                      <div className="form-text">{t("accounts.belowZeroLimitHint")}</div>
                    </FormGroup>
                  </YesNoChoice>
                  {touched && belowZero === undefined && <div className="invalid-feedback d-block">{t("validation.answerYesNo")}</div>}
                </>
              )}
            </>
          )}

          {step === "review" && (
            <>
              <div style={{ width: 150 }} className="mb-3">
                <BankCard name={shownName} kind={kind} finish={kind === "cash" ? "cash" : color} amount={value !== undefined ? String(value) : undefined} />
              </div>
              <div className={wiz.wizCard}>
                {rows.map((row) => (
                  <button key={row.label} type="button" className={wiz.wizRow} onClick={() => goTo(row.step)}>
                    <span className={wiz.wizLabel}>{row.label}</span>
                    <span className={wiz.wizValue}>{row.value}</span>
                  </button>
                ))}
              </div>
            </>
          )}

          {/* Asked only once the bin in the footer is pressed. */}
          {account && onDelete && confirming && (
            <div className="border-top mt-3 pt-3">
              <p className="small mb-2">{t("accounts.deleteConfirm", { name: account.name })}</p>
              {deleteGuard.locked && <p className="small text-body-secondary mb-2">{deleteGuard.reason}</p>}
              <div className="d-flex gap-2">
                <ActionButton intent="cancel" size="sm" onClick={() => setConfirming(false)}>
                  {t("common.cancel")}
                </ActionButton>
                <ActionButton intent="destroy" size="sm" onClick={onDelete} disabled={deleteGuard.locked}>
                  {t("common.delete")}
                </ActionButton>
              </div>
            </div>
          )}
        </ModalBody>

        {/* The bin far left, then Back / Cancel; Next or Save on the right, away
            from the bin: a slip of the thumb beside Save started the wrong thing. */}
        {/* Delete far left, a rule, then the way out (rule 15b, `DialogFooter`). */}
        <DialogFooter
          remove={account && onDelete && !confirming ? <DeleteButton opensConfirm iconOnly label={t("accounts.delete")} onClick={() => setConfirming(true)} /> : undefined}
          back={
            step === "what" ? (
              <ActionButton intent="cancel" type="button" onClick={onClose}>
                {t("common.cancel")}
              </ActionButton>
            ) : (
              <ActionButton intent="back" type="button" onClick={() => setStep(STEPS[index - 1])}>
                ‹ {t("common.back")}
              </ActionButton>
            )
          }
        >
          {step === "review" ? (
            <div className="d-flex align-items-center gap-2">
              <UnchangedHint show={unchanged} />
              <ActionButton intent="save" type="submit" disabled={unchanged}>
                {t("common.save")}
              </ActionButton>
            </div>
          ) : (
            <ActionButton intent="next" type="submit">
              {t("common.next")} ›
            </ActionButton>
          )}
        </DialogFooter>
      </form>
    </Modal>
  );
}

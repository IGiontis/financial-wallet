import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { FiRefreshCw } from "react-icons/fi";
import { FormFeedback, Label, Modal, ModalBody, ModalHeader } from "reactstrap";
import { useTranslation } from "react-i18next";
import { toast } from "react-toastify";
import { ActionButton } from "../../shared/buttons";
import { DialogFooter } from "../../shared/components/DialogFooter";
import { FORM_MODAL } from "../../shared/components/formModal";
import { MoneyInput } from "../../shared/components/MoneyInput";
import { RequiredMark } from "../../shared/components/RequiredMark";
import { YesNoChoice } from "../../shared/components/YesNoChoice";
import { useCurrencyConverter } from "../../shared/hooks/useCurrencyConverter";
import wiz from "../../shared/css/Wizard.module.css";
import { fixedReading, fixOutcome, newId, parseAmount, type BalanceFix as Fix } from "./accountsUtils";
import { useMoneyAccounts } from "./useMoneyAccounts";
import styles from "./css/BalanceFix.module.css";

/**
 * «Ενημέρωση υπολοίπου» beside a refusal: the balance is brought up to date
 * without leaving the form. It opens as a step over the same dialog — the form
 * underneath is hidden, not unmounted, so nothing typed is lost. On a page (no
 * dialog around it) it opens a dialog of its own.
 */
export function BalanceFix({ fix, className = "" }: { fix: Fix; className?: string }) {
  const { t } = useTranslation();
  const button = useRef<HTMLSpanElement>(null);
  const [host, setHost] = useState<Element | "page" | null>(null);

  const open = () => setHost(button.current?.closest(".modal-content") ?? "page");
  const close = () => {
    setHost(null);
    // Back to the form: the keyboard lands on its first field, not on nothing.
    if (host instanceof Element) requestAnimationFrame(() => host.querySelector<HTMLInputElement>("form input")?.focus());
  };
  const tone = host instanceof Element ? [...(host.querySelector(".modal-header")?.classList ?? [])].filter((c) => c.startsWith("tone-head")).join(" ") : "";

  return (
    <span ref={button} className={`d-block mt-2 ${className}`}>
      <ActionButton intent="secondary" size="sm" type="button" onClick={open}>
        <FiRefreshCw size={15} className="me-2" aria-hidden />
        {t("accounts.fix.button")}
      </ActionButton>
      {host instanceof Element && createPortal(<FixStep fix={fix} tone={tone} onClose={close} />, host)}
      {host === "page" && (
        <Modal {...FORM_MODAL} isOpen toggle={close} centered scrollable>
          <FixStep fix={fix} onClose={close} />
        </Modal>
      )}
    </span>
  );
}

function FixStep({ fix, tone, onClose }: { fix: Fix; tone?: string; onClose: () => void }) {
  const { t } = useTranslation();
  const { format, baseCurrency } = useCurrencyConverter();
  const { accounts, latest, transactions, setCheckIns } = useMoneyAccounts();
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const [raw, setRaw] = useState("");
  const [left, setLeft] = useState(true);
  const [tried, setTried] = useState(false);
  const account = accounts.find((a) => a.id === fix.accountId);
  const shows = parseAmount(raw);
  const outcome = shows === undefined ? undefined : fixOutcome(fix, shows, left);
  const short = outcome?.short ?? 0;

  useEffect(() => {
    root.current?.querySelector("input")?.focus();
  }, []);

  const save = () => {
    if (!latest || !outcome || short > 0) return setTried(true);
    const reading = fixedReading(accounts, latest, transactions, fix.accountId, outcome.reading, new Date());
    setCheckIns((prev) => [...prev, { id: newId(), ...reading }]);
    toast.success(t("toasts.readingSaved"));
    onClose();
  };

  // The dialog's own keys would act on the form hidden underneath: Escape would close it, Tab would walk into it.
  const ownEscape = (e: KeyboardEvent) => {
    if (e.key !== "Escape") return;
    e.stopPropagation();
    onClose();
  };
  const ownTab = (e: KeyboardEvent) => {
    if (e.key !== "Tab") return;
    e.stopPropagation();
    const stops = [...(root.current?.querySelectorAll<HTMLElement>("button:not([tabindex='-1']), input") ?? [])];
    const from = e.shiftKey ? stops[0] : stops.at(-1);
    if (document.activeElement !== from) return;
    e.preventDefault();
    (e.shiftKey ? stops.at(-1) : stops[0])?.focus();
  };

  return (
    <div ref={root} className={styles.step} role="group" aria-label={t("accounts.fix.button")} onKeyUp={ownEscape} onKeyDown={ownTab}>
      <ModalHeader className={tone} toggle={onClose}>
        {t("accounts.fix.title", { name: account?.name ?? "" })}
      </ModalHeader>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          // A portal's events reach the form it was opened from.
          e.stopPropagation();
          save();
        }}
      >
        <ModalBody>
          <Label for={id} className="fw-semibold">
            {t(account?.kind === "cash" ? "accounts.fix.askCash" : "accounts.fix.askBank")}
            <RequiredMark />
          </Label>
          <MoneyInput id={id} type="text" min={null} required currency={baseCurrency} value={raw} onChange={setRaw} invalid={(tried && !outcome) || short > 0}>
            {!outcome && <FormFeedback>{t("accounts.fix.needed")}</FormFeedback>}
          </MoneyInput>
          {fix.leaves > 0 && (
            <YesNoChoice
              className="mt-3"
              question={t("accounts.fix.askLeft", { amount: format(fix.leaves) })}
              value={left}
              onChange={setLeft}
              yesHint={t("accounts.fix.yesHint")}
              noHint={t("accounts.fix.noHint")}
            />
          )}
          {short > 0 && (
            <div className="invalid-feedback d-block" role="alert">
              {t(fix.floor > 0 ? "accounts.fix.stillShortHeld" : "accounts.fix.stillShort", { short: format(short) })}
            </div>
          )}
          {outcome && short === 0 && (
            <div className={`${wiz.wizCard} mt-3`}>
              <div className={wiz.wizStatic}>
                <span className={wiz.wizLabel}>{t("accounts.fix.after")}</span>
                <span className={wiz.wizValue}>{format(outcome.after)}</span>
              </div>
            </div>
          )}
          {outcome && short === 0 && outcome.reading !== outcome.after && (
            <div className={`${wiz.wizNote} mt-2`}>{t("accounts.fix.until", { amount: format(outcome.reading) })}</div>
          )}
        </ModalBody>
        <DialogFooter
          back={
            <ActionButton intent="back" type="button" onClick={onClose}>
              ‹ {t("common.back")}
            </ActionButton>
          }
        >
          <ActionButton intent="save" type="submit">
            {t("accounts.fix.save")}
          </ActionButton>
        </DialogFooter>
      </form>
    </div>
  );
}

export default BalanceFix;

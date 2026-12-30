import { useState } from "react";
import { toast } from "react-toastify";
import { useRunOnce } from "../../../shared/hooks/useRunOnce";
import { answerOrLetGo } from "../../../shared/utils/pendingRecords";
import { Alert, Modal, ModalHeader, ModalBody, ModalFooter, Input, Label } from "reactstrap";
import { ActionButton } from "../../../shared/buttons";
import { useTranslation } from "react-i18next";
import { useDataReady } from "../../../shared/hooks/useDataReady";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../../../shared/hooks/useAuth";
import { resetUserData, type ResetScope } from "../../../firebase/firestore";
import { useOfflineGuard } from "../../../shared/hooks/useOfflineGuard";
import DownloadFirst from "./DownloadFirst";
import { FORM_MODAL } from "../../../shared/components/formModal";
import { RequiredMark } from "../../../shared/components/RequiredMark";
import { useHasAccess } from "../../../shared/hooks/useHasAccess";
import { useWorkspaceSetting } from "../../../shared/hooks/useWorkspaceSetting";
import { BUSINESSES_KEY } from "../../business/businessKeys";
import { toastDeleted } from "../../../shared/feedback/toastDeleted";

/** Order shown in the dialog; every switch names exactly what it clears. */
const SCOPE_ITEMS: { key: keyof ResetScope; labelKey: string; hintKey: string }[] = [
  { key: "transactions", labelKey: "settings.resetTransactions", hintKey: "settings.resetTransactionsHint" },
  { key: "bills", labelKey: "settings.resetBills", hintKey: "settings.resetBillsHint" },
  { key: "goals", labelKey: "settings.resetGoals", hintKey: "settings.resetGoalsHint" },
  { key: "debts", labelKey: "settings.resetDebts", hintKey: "settings.resetDebtsHint" },
  { key: "business", labelKey: "settings.resetBusiness", hintKey: "settings.resetBusinessHint" },
  { key: "budgets", labelKey: "settings.resetBudgets", hintKey: "settings.resetBudgetsHint" },
  { key: "categories", labelKey: "settings.resetCategories", hintKey: "settings.resetCategoriesHint" },
];

const CONFIRM_WORD = "RESET";

/**
 * Starting over without losing the login, the profile or the default categories, which are never in scope here. The user's
 * own categories are opt-in.
 */
export default function ResetDataSection() {
  const { t } = useTranslation();
  const ready = useDataReady();
  const { currentUser } = useAuth();
  const queryClient = useQueryClient();

  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState<ResetScope>({ transactions: true, bills: true, goals: true, debts: true, business: true, budgets: true, categories: false });
  const [confirmText, setConfirmText] = useState("");
  // Runs once (a ref, before the button is drawn disabled); the dialog is locked meanwhile.
  const [runOnce, busy] = useRunOnce();
  // Clearing collections is a deletion like any other: it waits for the live
  // account rather than being queued against a cached copy.
  const deleteGuard = useOfflineGuard("delete");
  const [error, setError] = useState("");
  const [deleted, setDeleted] = useState<number | null>(null);

  const [businesses] = useWorkspaceSetting<unknown[]>(BUSINESSES_KEY, []);
  const businessOn = useHasAccess("business");
  const hasBusiness = businessOn || businesses.length > 0;
  const items = SCOPE_ITEMS.filter((item) => item.key !== "business" || hasBusiness);

  const anySelected = items.some((item) => scope[item.key]);
  // Typing the word is the brake. This cannot be undone, so a single click is too cheap for what it destroys.
  const confirmed = confirmText.trim().toUpperCase() === CONFIRM_WORD;

  const close = () => {
    if (busy) return;
    setOpen(false);
    setConfirmText("");
    setError("");
    setDeleted(null);
  };

  // Online only: waits for the answer, 7 s at most (`answerOrLetGo`). On time, the dialog shows what went; past that it lets
  // go with «Συνεχίζει…» and the answer comes as a toast.
  const run = () =>
    runOnce(() => {
      if (!currentUser || !anySelected || !confirmed) return;
      setError("");
      return answerOrLetGo(() => resetUserData(currentUser.uid, { ...scope, business: hasBusiness && scope.business }), {
        succeeded: (count) => {
          // Everything on screen was built from what just went, so the whole cache is dropped. Not waited for: the reads behind it
          // are the server's to answer.
          void queryClient.invalidateQueries();
          setDeleted(count);
          setConfirmText("");
          toastDeleted(t("settings.resetDone", { count }));
        },
        failed: () => {
          setError(t("errors.generic"));
          toast.error(t("toasts.resetFailed"));
        },
        letGo: () => {
          setOpen(false);
          setConfirmText("");
          setError("");
          setDeleted(null);
        },
      });
    });

  return (
    <>
      <p className="text-body-secondary" style={{ fontSize: "var(--fs-text)" }}>
        {t("settings.resetBody")}
      </p>
      {/* Not before the account's data has come: it would be emptying what is not here yet. */}
      <ActionButton intent="warning" onClick={() => setOpen(true)} disabled={!ready} title={ready ? undefined : t("common.loadingData")}>
        {t("settings.resetAction")}
      </ActionButton>

      <Modal {...FORM_MODAL} isOpen={open} toggle={close} keyboard={!busy} centered>
        <ModalHeader toggle={busy ? undefined : close}>{t("settings.resetTitle")}</ModalHeader>
        <ModalBody>
          {deleted !== null ? (
            <Alert color="success" className="mb-0" style={{ fontSize: "var(--fs-text)" }}>
              {t("settings.resetDone", { count: deleted })}
            </Alert>
          ) : (
            <>
              <p style={{ fontSize: "var(--fs-text)" }}>{t("settings.resetChoose")}</p>

              <div className="d-flex flex-column gap-2 mb-3">
                {items.map((item) => (
                  <label
                    key={item.key}
                    className="d-flex align-items-start gap-2 px-2 py-2"
                    style={{ background: "var(--color-background-secondary)", borderRadius: "var(--radius-tile)", cursor: "pointer" }}
                  >
                    <Input
                      type="checkbox"
                      className="mt-1 flex-shrink-0"
                      checked={!!scope[item.key]}
                      onChange={(e) => setScope((s) => ({ ...s, [item.key]: e.target.checked }))}
                    />
                    <span style={{ minWidth: 0 }}>
                      <span className="d-block fw-medium" style={{ fontSize: "var(--fs-text)" }}>
                        {t(item.labelKey)}
                      </span>
                      <span className="d-block text-body-secondary" style={{ fontSize: "var(--fs-small)" }}>
                        {t(item.hintKey)}
                      </span>
                      {/* One of the two stays, and with it the money they share. */}
                      {(item.key === "debts" || item.key === "business") && !!scope[item.key] !== !!scope.transactions && (
                        <span className="d-block" style={{ fontSize: "var(--fs-small)" }}>
                          {t("settings.resetMoneyStays")}
                        </span>
                      )}
                    </span>
                  </label>
                ))}
              </div>

              <Alert color="secondary" className="py-2" style={{ fontSize: "var(--fs-small)" }}>
                {t("settings.resetKeeps")}
              </Alert>
              <DownloadFirst />

              <Label for="reset-confirm" className="small fw-medium">
                {t("settings.resetTypeToConfirm", { word: CONFIRM_WORD })}
                <RequiredMark />
              </Label>
              <Input id="reset-confirm" aria-required value={confirmText} onChange={(e) => setConfirmText(e.target.value)} placeholder={CONFIRM_WORD} autoComplete="off" />

              {!anySelected && (
                <Alert color="warning" className="py-2 mt-2 mb-0" style={{ fontSize: "var(--fs-small)" }}>
                  {t("settings.resetNothingSelected")}
                </Alert>
              )}
              {error && (
                <Alert color="danger" className="py-2 mt-2 mb-0" style={{ fontSize: "var(--fs-small)" }}>
                  {error}
                </Alert>
              )}
            </>
          )}
        </ModalBody>
        {/* Done: only the count is left to read, the × closes it. */}
        {deleted === null && (
          <ModalFooter>
            <ActionButton intent="cancel" onClick={close} disabled={busy}>
              {t("common.cancel")}
            </ActionButton>
            <ActionButton intent="destroy" onClick={() => void run()} aria-busy={busy || undefined} disabled={busy || !anySelected || !confirmed || deleteGuard.locked} title={deleteGuard.reason}>
              {busy ? t("common.deleting") : t("settings.resetConfirmAction")}
            </ActionButton>
          </ModalFooter>
        )}
      </Modal>
    </>
  );
}

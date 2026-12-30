import { createElement, lazy, Suspense, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { toast } from "react-toastify";
import { FiCreditCard, FiPlus, FiPlusCircle, FiX } from "react-icons/fi";
import { pageGroupFor, pageIconFor } from "../../shared/utils/pageIcons";
import { useCategories, useCreateTransaction } from "../transactions/hooks/useTransactions";
import { saveWithoutWaiting } from "../../shared/utils/saveWithoutWaiting";
import { useCurrentPageAdd } from "../../shared/hooks/usePageAdd";
import { useDataReady } from "../../shared/hooks/useDataReady";
import type { CreateTransactionDTO } from "../../shared/types/IndexTypes";
import type { GoalMoneyKind } from "../budget/goalMoneyChoices";
import styles from "./css/AddFab.module.css";

// Not in the first download: the forms arrive with the idle prefetch (the Transactions page holds both), or on the first tap.
const AddTransactionModal = lazy(() => import("../transactions/components/AddTransactionModal"));
const TransferWizard = lazy(() => import("../transactions/components/TransferWizard"));
const GoalMoneyPick = lazy(() => import("../budget/GoalMoneyPick"));

/** The address the app icon's shortcut opens: any page, with this asking for a new transaction. */
export const ADD_PARAM = "quick";

/** A page that is itself a form: its own Back and Next sit where the «+» would. */
const FORM_PAGES = new Set(["/business/new"]);

/**
 * The «+» on every page that is not a form itself (`FORM_PAGES`). On a page with an add of its own (`usePageAdd`) it asks
 * first, in a small menu: the page's new, then a new transaction; elsewhere it opens the income/expense form at once. The
 * form is also opened by the app icon's shortcut and the old «Νέα συναλλαγή» address (`?quick=expense`), on any page.
 */
export function AddFab() {
  const { t } = useTranslation();
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const pageAdd = useCurrentPageAdd();
  // Shut until the account's data has come: a form with no categories or cards cannot be filled.
  const ready = useDataReady();
  const [open, setOpen] = useState<"transaction" | "transfer" | GoalMoneyKind | null>(null);
  // The menu belongs to the page it was opened on: another page, and it is gone.
  const [askingOn, setAskingOn] = useState<string | null>(null);
  const asking = !!pageAdd && askingOn === pathname;
  const stopAsking = () => setAskingOn(null);
  // The page's own line wears its section's icon, as the square «+» in its header does.
  const pageIcon = createElement(pageIconFor(pathname) ?? FiPlusCircle, { "aria-hidden": true, className: `${styles.itemIcon} ${styles.pageItemIcon}` });
  // In the colour of the page's menu group, as the square «+» in its header; a page in no group (Settings) keeps its own fill.
  const group = pageGroupFor(pathname);
  const groupColour = group ? ({ "--g": `var(--add-group-${group})` } as React.CSSProperties) : undefined;

  // From the shortcut on the app icon: open for as long as the address asks; closing takes the question off it.
  const fromShortcut = new URLSearchParams(search).get(ADD_PARAM) === "expense" && ready;
  const dialog = open ?? (fromShortcut ? "transaction" : null);
  const close = () => {
    setOpen(null);
    if (fromShortcut) navigate(pathname, { replace: true });
  };

  const label = !ready ? t("common.loadingData") : asking ? t("common.close") : pageAdd ? t("transactions.fabQuestion") : t("transactions.addTransaction");

  return (
    <>
      {asking && pageAdd && (
        <>
          {/* A tap anywhere else closes it, as Escape does. */}
          <div className={styles.veil} onClick={stopAsking} aria-hidden />
          <div className={styles.menu} style={groupColour} role="menu" aria-labelledby="fab-question" onKeyDown={(e) => e.key === "Escape" && stopAsking()}>
            <p className={styles.question} id="fab-question">
              {t("transactions.fabQuestion")}
            </p>
            <button
              type="button"
              role="menuitem"
              className={styles.item}
              autoFocus
              onClick={() => {
                stopAsking();
                pageAdd.onAdd();
              }}
            >
              {pageIcon}
              <span>{pageAdd.label}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className={styles.item}
              onClick={() => {
                stopAsking();
                setOpen("transaction");
              }}
            >
              <FiCreditCard aria-hidden className={styles.itemIcon} />
              <span>
                {t("transactions.fabNewTransaction")}
                <small className={styles.itemHint}>{t("transactions.fabNewTransactionHint")}</small>
              </span>
            </button>
          </div>
        </>
      )}
      {!FORM_PAGES.has(pathname) && (
        <button
          type="button"
          className={`${styles.fab} ${group ? styles.grouped : ""}`}
          style={groupColour}
          onClick={() => (asking ? stopAsking() : pageAdd ? setAskingOn(pathname) : setOpen("transaction"))}
          aria-label={label}
          title={label}
          disabled={!ready}
          aria-haspopup={pageAdd ? "menu" : undefined}
          aria-expanded={pageAdd ? asking : undefined}
          data-tour="quick-expense"
        >
          {asking ? <FiX aria-hidden /> : <FiPlus aria-hidden />}
        </button>
      )}
      {/* Mounted with the form: one always there would hold back the redirect that opens it (`/transactions/new`) until the form is in. */}
      {dialog && (
        <Suspense fallback={null}>
          {dialog === "transaction" ? (
            <TransactionDialog onClose={close} onPickTransfer={() => setOpen("transfer")} onPickGoalMoney={setOpen} />
          ) : dialog === "transfer" ? (
            <TransferWizard onClose={close} onBack={() => setOpen("transaction")} />
          ) : (
            <GoalMoneyPick of={dialog} onClose={close} onBack={() => setOpen("transaction")} />
          )}
        </Suspense>
      )}
    </>
  );
}

function TransactionDialog({ onClose, onPickTransfer, onPickGoalMoney }: { onClose: () => void; onPickTransfer: () => void; onPickGoalMoney: (of: GoalMoneyKind) => void }) {
  const { t } = useTranslation();
  const { data: categories = [] } = useCategories();
  const create = useCreateTransaction();
  const handleCreate = (data: CreateTransactionDTO): Promise<void> => saveWithoutWaiting(create, data, () => toast.error(t("transactions.saveFailed")));
  return <AddTransactionModal isOpen onClose={onClose} categories={categories} onSubmit={handleCreate} onPickTransfer={onPickTransfer} onPickGoalMoney={onPickGoalMoney} />;
}

export default AddFab;

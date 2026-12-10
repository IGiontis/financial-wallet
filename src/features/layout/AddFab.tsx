import { createElement, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { toast } from "react-toastify";
import { FiCreditCard, FiPlus, FiPlusCircle, FiX } from "react-icons/fi";
import { pageGroupFor, pageIconFor } from "../../shared/utils/pageIcons";
import AddTransactionModal from "../transactions/components/AddTransactionModal";
import TransferWizard from "../transactions/components/TransferWizard";
import { useCategories, useCreateTransaction } from "../transactions/hooks/useTransactions";
import { saveWithoutWaiting } from "../../shared/utils/saveWithoutWaiting";
import { useCurrentPageAdd } from "../../shared/hooks/usePageAdd";
import { useDataReady } from "../../shared/hooks/useDataReady";
import type { CreateTransactionDTO } from "../../shared/types/IndexTypes";
import styles from "./css/AddFab.module.css";

/** The address the app icon's shortcut opens: any page, with this asking for a new transaction. */
export const ADD_PARAM = "quick";

/**
 * The «+» on every page, bottom right. On a page with an add of its own —
 * Bills, Goals, Banks & cash… (`usePageAdd`) — it asks first, in a small menu
 * over itself: «Τι θες να προσθέσεις;», the page's own new, then a new
 * transaction (R47, owner's «Α», 2026-12-08). Everywhere else it opens the
 * ordinary income/expense form at once, the same one the Transactions page
 * opens, with «Μεταφορά» swapping in its own wizard. The square «+» in a
 * page's header still opens the page's own add directly.
 *
 * Also opened by the app icon's shortcut (`?quick=expense`).
 */
export function AddFab() {
  const { t } = useTranslation();
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const pageAdd = useCurrentPageAdd();
  // Shut until the account's data has come: a form on no categories or cards is a form that cannot be filled (R51).
  const ready = useDataReady();
  const [open, setOpen] = useState<"transaction" | "transfer" | null>(null);
  // The menu belongs to the page it was opened on: another page, and it is gone.
  const [askingOn, setAskingOn] = useState<string | null>(null);
  const asking = !!pageAdd && askingOn === pathname;
  const stopAsking = () => setAskingOn(null);
  // The page's own line wears its section's icon, as the square «+» in its header does (R18).
  const pageIcon = createElement(pageIconFor(pathname) ?? FiPlusCircle, { "aria-hidden": true, className: `${styles.itemIcon} ${styles.pageItemIcon}` });
  // In the colour of the page's menu group, as the square «+» in its header is (owner's «Β», 2026-12-10);
  // where the page is in no group (Settings) it keeps its own fill.
  const group = pageGroupFor(pathname);
  const groupColour = group ? ({ "--g": `var(--add-group-${group})` } as React.CSSProperties) : undefined;

  // From the shortcut on the app icon: open for as long as the address asks; closing takes the question off it.
  const fromShortcut = new URLSearchParams(search).get(ADD_PARAM) === "expense" && ready;
  const close = () => {
    setOpen(null);
    if (fromShortcut) navigate(pathname, { replace: true });
  };

  // Not over the full form, which is the same thing as a page.
  const onFullForm = pathname.startsWith("/transactions/new");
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
      {!onFullForm && (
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
      {(open === "transaction" || (fromShortcut && open === null)) && <TransactionDialog onClose={close} onPickTransfer={() => setOpen("transfer")} />}
      {open === "transfer" && <TransferWizard onClose={close} onBack={() => setOpen("transaction")} />}
    </>
  );
}

function TransactionDialog({ onClose, onPickTransfer }: { onClose: () => void; onPickTransfer: () => void }) {
  const { t } = useTranslation();
  const { data: categories = [] } = useCategories();
  const create = useCreateTransaction();
  const handleCreate = (data: CreateTransactionDTO): Promise<void> => saveWithoutWaiting(create, data, () => toast.error(t("transactions.saveFailed")));
  return <AddTransactionModal isOpen onClose={onClose} categories={categories} onSubmit={handleCreate} onPickTransfer={onPickTransfer} />;
}

export default AddFab;

import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { FiArrowRight, FiLock, FiTarget } from "react-icons/fi";
import type { LockState } from "../hooks/useRecordLocks";

/**
 * Says why a record that is half of a linked set can't be changed freely here, with the way to where it is («Αλλάζει από τα
 * Δάνεια»: the Debts page, on the person). Nothing for a record that is free.
 */
export function LockNote({ state, onLeave, deleting = false }: { state: LockState | undefined; onLeave?: () => void; /** Under a delete question: only what the delete does. */ deleting?: boolean }) {
  const { t } = useTranslation();
  if (state?.pending) return <p className="small text-body-secondary mt-3 mb-0">{t("transactions.lockChecking")}</p>;
  const lock = state?.lock;
  // A «Κλείσιμο ημέρας»'s profit (or loss) record: it and its closing live on «Δουλειά».
  if (lock?.kind === "business")
    return (
      <div className="small mt-3 mb-0 d-flex flex-column gap-1" role="note">
        <Link to="/business" onClick={onLeave} className="d-inline-flex align-items-center gap-1 fw-semibold align-self-start">
          <FiLock size={13} aria-hidden />
          {t("transactions.lockFromBusiness")}
          <FiArrowRight size={13} aria-hidden />
        </Link>
        <span className="text-body-secondary">{t("transactions.businessLocked")}</span>
      </div>
    );
  if (lock?.kind === "goalPaid") {
    const free = lock.ownMoney && lock.goalOpen;
    const why = free ? "transactions.lockGoalPaidMoves" : lock.ownMoney && lock.goalOpen === false ? "transactions.lockGoalPaidClosed" : "transactions.lockGoalPaidWhy";
    return (
      <div className="small mt-3 mb-0 d-flex flex-column gap-1" role="note">
        <span className="d-inline-flex align-items-center gap-1 fw-semibold">
          {free ? <FiTarget size={13} aria-hidden /> : <FiLock size={13} aria-hidden />}
          {t("transactions.lockGoalPaid", { name: lock.goal })}
        </span>
        <span className="text-body-secondary">
          {!deleting && `${t(why)} `}
          {t(lock.goalOpen === undefined ? "transactions.lockGoalPaidDeleteEither" : lock.goalOpen ? "transactions.lockGoalPaidDeleteOpen" : "transactions.lockGoalPaidDelete")}
        </span>
      </div>
    );
  }
  if (!lock || (lock.kind !== "covered" && lock.kind !== "debt")) return null;

  const why =
    lock.kind === "debt"
      ? t("transactions.debtLocked")
      : t(lock.payeeLocked ? "transactions.lockCoveredNotesOnly" : "transactions.lockCoveredWhy", { person: lock.person });

  return (
    <div className="small mt-3 mb-0 d-flex flex-column gap-1" role="note">
      <Link to="/debts" state={lock.person ? { person: lock.person } : undefined} onClick={onLeave} className="d-inline-flex align-items-center gap-1 fw-semibold align-self-start">
        <FiLock size={13} aria-hidden />
        {t("transactions.lockFromDebts")}
        <FiArrowRight size={13} aria-hidden />
      </Link>
      <span className="text-body-secondary">{why}</span>
    </div>
  );
}

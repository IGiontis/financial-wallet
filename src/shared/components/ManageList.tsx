import { Badge, Input } from "reactstrap";
import { useTranslation } from "react-i18next";
import { FiEdit2, FiTrash2 } from "react-icons/fi";
import { RowMenu } from "./RowMenu";
import { Skeleton } from "./Skeletons";
import styles from "../css/ManageList.module.css";

export interface ManageItem {
  id: string;
  name: string;
  /** An emoji, the item's category or kind. */
  icon: string;
  /** When it comes, in words: «κάθε μήνα στις 12». */
  meta: string;
  /** Off in some way — paused, stopped, archived. Dims the row. */
  offTag?: string;
  /** Said of it without dimming it: «Μισθός». */
  tag?: string;
  /** On or off, shown as a switch when the list can change it. */
  active?: boolean;
}

export interface ManageGroup {
  key: string;
  title: string;
  /** A Bootstrap colour name for the group's chip. */
  tone?: string;
  items: ManageItem[];
}

/** «Διαχείριση»: no amounts and nothing to pay — each row says when it comes and whether it is off, and opens the edit; its ⋮ edits and deletes. */
export function ManageList({
  groups,
  hint,
  onEdit,
  onDelete,
  deleteLocked,
  deleteReason,
  onToggle,
  flash,
}: {
  groups: ManageGroup[];
  /** Switches one on or off. Absent: no switches. */
  onToggle?: (id: string, active: boolean) => void;
  hint?: string;
  onEdit: (id: string) => void;
  onDelete: (id: string) => void;
  deleteLocked?: boolean;
  deleteReason?: string;
  /** The saved flash for an item just added or edited (`useSavedFlash`). */
  flash?: (id: string) => string;
}) {
  const { t } = useTranslation();
  return (
    <div className="d-flex flex-column gap-3">
      {hint && <p className="small text-body-secondary mb-0">{hint}</p>}
      {groups
        .filter((group) => group.items.length > 0)
        .map((group) => {
          const tone = group.tone ?? "secondary";
          return (
            <section key={group.key} aria-label={group.title}>
              <Badge pill color={`${tone}-subtle`} className={`text-${tone}-emphasis border border-${tone}-subtle ${styles.chip}`}>
                {group.title} · {group.items.length}
              </Badge>
              <ul className={styles.list}>
                {group.items.map((item) => (
                  <li key={item.id} className={`${styles.row} ${item.offTag || item.active === false ? styles.rowOff : ""} ${flash?.(item.id) ?? ""}`}>
                    <button type="button" className={styles.main} onClick={() => onEdit(item.id)} aria-label={t("manage.editName", { name: item.name })}>
                      <span className={styles.icon} aria-hidden>
                        {item.icon}
                      </span>
                      <span className={styles.text}>
                        <span className={styles.name}>
                          <span className={styles.nameText}>{item.name}</span>
                          {item.tag && <span className={`${styles.tag} ${styles.tagOn}`}>{item.tag}</span>}
                          {item.offTag && <span className={styles.tag}>{item.offTag}</span>}
                        </span>
                        <span className={styles.meta}>{item.meta}</span>
                      </span>
                    </button>
                    {onToggle && item.active !== undefined && (
                      // A switch rather than a word: on or off in one tap, and plain to see which.
                      // Bootstrap draws it as a switch only inside `.form-switch`.
                      <span className={`form-switch ${styles.switchWrap}`}>
                        <Input
                          type="switch"
                          role="switch"
                          className={styles.toggle}
                          checked={item.active}
                          onChange={(e) => onToggle(item.id, e.target.checked)}
                          aria-label={t("manage.activeName", { name: item.name })}
                          title={t(item.active ? "manage.on" : "manage.off")}
                        />
                      </span>
                    )}
                    <RowMenu
                      label={t("common.rowActions", { name: item.name })}
                      entries={[
                        { label: t("common.edit"), icon: <FiEdit2 aria-hidden />, onSelect: () => onEdit(item.id) },
                        { label: t("common.delete"), icon: <FiTrash2 aria-hidden />, danger: true, disabled: deleteLocked, reason: deleteReason, onSelect: () => onDelete(item.id) },
                      ]}
                    />
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
    </div>
  );
}

/** The list while its items come; `switches`: one at each row's end. */
export function ManageListSkeleton({ rows = 6, switches = true }: { rows?: number; switches?: boolean }) {
  return (
    <div className="d-flex flex-column gap-3" aria-busy>
      <p className="small text-body-secondary mb-0">
        <Skeleton width="65%" />
      </p>
      <div>
        <Skeleton width={84} height={20} style={{ borderRadius: "var(--radius-pill)" }} />
        <div className={styles.list}>
          {Array.from({ length: rows }, (_, i) => (
            <div key={i} className={styles.row}>
              <span className={styles.main}>
                <Skeleton width={32} height={32} style={{ borderRadius: "var(--radius-icon)" }} />
                <span className={styles.text}>
                  <span className={styles.name}>
                    <Skeleton width={100 + ((i * 29) % 60)} />
                  </span>
                  <span className={styles.meta}>
                    <Skeleton width={130} />
                  </span>
                </span>
              </span>
              {switches && <Skeleton width={36} height={20} style={{ borderRadius: "var(--radius-pill)" }} />}
              <Skeleton width={16} height={20} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default ManageList;

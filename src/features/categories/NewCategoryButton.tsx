import { useState } from "react";
import { toast } from "react-toastify";
import { useAuth } from "../../shared/hooks/useAuth";
import { useRunOnce } from "../../shared/hooks/useRunOnce";
import { ActionButton } from "../../shared/buttons";
import { useTranslation } from "react-i18next";
import { sameName } from "../../shared/utils/nameMatch";
import { FiPlus } from "react-icons/fi";
import type { Category } from "../../shared/types/IndexTypes";
import { newCategoryIds, useCreateCategoryScope } from "../transactions/hooks/useTransactions";
import { saveWithoutWaiting } from "../../shared/utils/saveWithoutWaiting";
import CategoryModal from "./CategoryModal";
import { useCategoryPresets } from "./useCategoryPresets";

interface NewCategoryButtonProps {
  categories: Category[];
  /** Whatever the surrounding form is recording — the starting choice. */
  type: "expense" | "income";
  /** Receives the category itself, to select at once: the list the form holds does not have a new one yet. */
  onCreated: (category: Category) => void;
  size?: "sm" | "md" | "lg";
  /** Drawn as a square of the picker's grid, with this class and its word, instead of a «+» button. */
  tileClass?: string;
}

/**
 * Adds a category without leaving the form being filled in: a trip to Settings and back would lose what was already typed.
 */
export default function NewCategoryButton({ categories, type, onCreated, size, tileClass }: NewCategoryButtonProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const { currentUser } = useAuth();
  const createCategory = useCreateCategoryScope();
  const { change: changePresets } = useCategoryPresets();
  // Runs once and waits for the server: no second category from a second press.
  const [run, creating] = useRunOnce();

  return (
    <>
      {tileClass ? (
        <button type="button" className={tileClass} aria-label={t("categories.new")} onClick={() => setOpen(true)}>
          <FiPlus size={20} aria-hidden />
          <span>{t("categories.newShort")}</span>
        </button>
      ) : (
        <ActionButton
          type="button"
          intent="secondary"
          size={size}
          onClick={() => setOpen(true)}
          aria-label={t("categories.new")}
          title={t("categories.new")}
          style={{ flexShrink: 0 }}
        >
          <FiPlus size={14} />
        </ActionButton>
      )}

      {open && (
        <CategoryModal
          existing={categories}
          scope={type}
          isSaving={creating}
          onClose={() => setOpen(false)}
          // The one already there, on the side this form records.
          onUseExisting={(existing) => {
            setOpen(false);
            const pick = existing.type === type ? existing : categories.find((c) => c.type === type && sameName(c.name, existing.name));
            if (!pick) return;
            // Hidden, and now wanted: back on the lists.
            if (pick.hidden) changePresets([pick.id], { hidden: undefined });
            onCreated(pick);
          }}
          onSubmit={(values) =>
            void run(() => {
              // Never waits for the server: the ids are made here, the category is on the list at once and picked in the form; a refusal
              // later takes it off and says so (`saveWithoutWaiting`).
              const ids = newCategoryIds(values.scope);
              void saveWithoutWaiting(createCategory, { ...values, ids }, () => toast.error(t("toasts.categorySaveFailed")));
              setOpen(false);
              toast.success(t("toasts.categoryCreated", { name: values.name }));
              // A "both" choice writes two documents; select the half this
              // form is actually recording.
              const id = ids[type];
              const now = new Date();
              if (id) onCreated({ id, type, name: values.name, icon: values.icon, userId: currentUser?.uid ?? null, isDefault: false, createdAt: now, updatedAt: now });
            })
          }
        />
      )}
    </>
  );
}

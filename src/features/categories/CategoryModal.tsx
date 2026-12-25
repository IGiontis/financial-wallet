import { useState } from "react";
import { Modal, ModalHeader, ModalBody, FormGroup, Label, Input, FormFeedback, FormText, Alert } from "reactstrap";
import { ActionButton } from "../../shared/buttons";
import { useTranslation } from "react-i18next";
import type { Category } from "../../shared/types/IndexTypes";
import { categoryLabel } from "../../shared/utils/categories";
import { categoryAliases, cleanCategoryName, findScopeDuplicates, firstGrapheme, scopeTypes, type CategoryScope } from "../../shared/utils/categoryNames";
import { matchName } from "../../shared/utils/nameMatch";
import { NameCheck } from "../../shared/components/NameCheck";
import { FORM_MODAL } from "../../shared/components/formModal";
import { DialogFooter } from "../../shared/components/DialogFooter";
import { iconProblem } from "../../shared/utils/iconText";
import { allowedScopes } from "./categoryScope";
import { RequiredMark } from "../../shared/components/RequiredMark";
import segmented from "../../shared/css/Segmented.module.css";
import { useFormChanged } from "../../shared/hooks/useFormChanged";
import { UnchangedHint } from "../../shared/components/UnchangedHint";

/** A small, deliberately unopinionated palette — enough to tell rows apart. */
const ICON_CHOICES = ["🧾", "💳", "🏦", "🚗", "🏠", "🛠️", "📚", "🎁", "🍼", "🐶", "💊", "✂️", "📦", "🎓", "⚖️", "🧳"];

interface CategoryModalProps {
  /** Every category already visible to the user — the duplicate check's input. */
  existing: Category[];
  /** What the surrounding form is recording, used as the starting choice. */
  scope: CategoryScope;
  /** Present when editing an existing category (or a both-ways pair). */
  category?: { name: string; icon?: string; scope: CategoryScope };
  isSaving: boolean;
  onClose: () => void;
  onSubmit: (values: { name: string; scope: CategoryScope; icon: string }) => void;
  /**
   * «Χρήση αυτού»: the one already there is taken instead of a new one — the
   * same name refused, or a similar one suggested («Kafes» for «Καφές»). Left
   * out, the dialog only says so.
   */
  onUseExisting?: (category: Category, label: string) => void;
}

/**
 * Creates or renames one of the user's own categories.
 *
 * The duplicate check runs as you type rather than on submit, because the
 * useful moment is before the effort: being told "that already exists, it's
 * called Rent" while typing "Ενοίκιο" is help, whereas the same message after
 * pressing Save is a rejection. It also matches across languages and accents —
 * see `findDuplicateCategory` for why a plain string comparison isn't enough.
 *
 * The scope is a three-way choice because plenty of categories genuinely work
 * both ways: betting, taxes, a loan, freelance work you sometimes refund.
 * Choosing "both" writes one document per type, which is how the seeded list
 * has always handled it. Editing, a one-sided category may still be widened to
 * «both», never turned to the other side — see `categoryScope`.
 */
export default function CategoryModal({ existing, scope: initialScope, category, isSaving, onClose, onSubmit, onUseExisting }: CategoryModalProps) {
  const { t } = useTranslation();
  const [name, setName] = useState(category?.name ?? "");
  const [scope, setScope] = useState<CategoryScope>(category?.scope ?? initialScope);
  const [icon, setIcon] = useState(category?.icon ?? ICON_CHOICES[0]);
  const [touched, setTouched] = useState(false);
  const [iconTouched, setIconTouched] = useState(false);

  const cleaned = cleanCategoryName(name);
  // Editing: the category being renamed is not its own duplicate.
  const others = category ? existing.filter((c) => c.name !== category.name) : existing;
  const duplicates = findScopeDuplicates(cleaned, scope, others);
  const duplicate = duplicates[0];
  // Not the same, but maybe meant: Greeklish or one typo away. Only suggested.
  const similar = duplicate ? null : matchName(cleaned, others.filter((c) => scopeTypes(scope).includes(c.type)), (c) => [categoryLabel(c.name, t), ...categoryAliases(c.name)]);
  const shownName = (c: Category) => `${c.icon ?? ""} ${categoryLabel(c.name, t)}`.trim();

  const tooShort = cleaned.length > 0 && cleaned.length < 2;
  const error = !cleaned ? "categories.nameRequired" : tooShort ? "categories.nameTooShort" : cleaned.length > 40 ? "categories.nameTooLong" : "";
  // One emoji only — a letter or a word is not an icon (see `isSingleIcon`).
  const iconError = iconProblem(icon);
  const showIconError = !!iconError && (touched || iconTouched);
  // «No change, no Save»: an edit that renames to the same name (spaces aside),
  // keeps the scope and the icon writes nothing.
  const { unchanged } = useFormChanged(category ? { name: category.name, scope: category.scope, icon: category.icon ?? ICON_CHOICES[0] } : undefined, { name: cleaned, scope, icon });
  const canSave = !error && !duplicate && !iconError && !isSaving && !unchanged;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    // Opened from inside another form (a goal, a bill), whose own submit React would send this one on to.
    e.stopPropagation();
    if (unchanged) return;
    setTouched(true);
    if (!canSave) return;
    onSubmit({ name: cleaned, scope, icon });
  };

  const SCOPES: { value: CategoryScope; labelKey: string }[] = [
    { value: "expense", labelKey: "transactions.expense" },
    { value: "income", labelKey: "transactions.income" },
    { value: "both", labelKey: "categories.both" },
  ];

  return (
    // Locked while the save runs: no closing it half-way.
    <Modal {...FORM_MODAL} isOpen toggle={isSaving ? () => undefined : onClose} keyboard={!isSaving} centered>
      <ModalHeader toggle={isSaving ? undefined : onClose}>{category ? t("categories.editTitle") : t("categories.newTitle")}</ModalHeader>

      <form onSubmit={submit} noValidate>
        <ModalBody>
          <FormGroup>
            <Label className="small fw-medium">
              {t("common.name")}
              <RequiredMark />
            </Label>
            <Input
              autoFocus
              aria-required
              value={name}
              onChange={(e) => setName(e.target.value)}
              // Only once something was typed: the dialog takes the focus as it opens (item 97b).
              onBlur={(e) => e.target.value.trim() !== "" && setTouched(true)}
              placeholder={t("categories.namePlaceholder")}
              invalid={touched && (!!error || !!duplicate)}
              maxLength={60}
            />
            <FormFeedback>{error ? t(error) : ""}</FormFeedback>
            {!duplicate && <FormText style={{ fontSize: "var(--fs-caption)" }}>{t("categories.nameHint")}</FormText>}
          </FormGroup>

          {/* Shown the moment it applies, not held back until Save */}
          {duplicate && (
            <Alert color="warning" className="py-2 d-flex flex-wrap align-items-center gap-2" style={{ fontSize: "var(--fs-small)" }}>
              <span className="text-break" style={{ minWidth: 0, flex: "1 1 10rem" }}>
                {t("categories.duplicateWarning", { name: shownName(duplicate) })}
              </span>
              {onUseExisting && (
                <ActionButton type="button" size="sm" intent="secondary" onClick={() => onUseExisting(duplicate, categoryLabel(duplicate.name, t))}>
                  {t("names.useExisting", { name: shownName(duplicate) })}
                </ActionButton>
              )}
            </Alert>
          )}
          {similar?.kind === "similar" && (
            <div className="mb-3">
              <NameCheck match={similar} label={shownName(similar.item)} onUse={onUseExisting ? () => onUseExisting(similar.item, categoryLabel(similar.item.name, t)) : undefined} />
            </div>
          )}

          <FormGroup>
            <Label className="small fw-medium d-block">{t("categories.usedFor")}</Label>
            {/* The app's one-of-many control: the chosen one in the brand colour. */}
            <div className={`${segmented.group} ${segmented.even}`} role="group" aria-label={t("categories.usedFor")}>
              {SCOPES.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className={`${segmented.item} ${scope === option.value ? segmented.active : ""}`}
                  aria-pressed={scope === option.value}
                  onClick={() => setScope(option.value)}
                  disabled={!!category && !allowedScopes(category.scope).includes(option.value)}
                >
                  {t(option.labelKey)}
                </button>
              ))}
            </div>
            <FormText style={{ fontSize: "var(--fs-caption)" }}>{!category ? t("categories.scopeHint") : category.scope === "both" ? t("categories.scopeBothLocked") : t("categories.scopeWiden")}</FormText>
          </FormGroup>

          <FormGroup className="mb-0">
            <Label className="small fw-medium">{t("categories.icon")}</Label>

            {/* The grid is a shortcut, not the vocabulary. Sixteen icons cannot
                cover what people track, and the keyboard already has thousands —
                so the field is the real control and the grid just fills it. */}
            <div className="d-flex align-items-center gap-2 mb-2">
              <Input
                value={icon}
                onChange={(e) => setIcon(firstGrapheme(e.target.value))}
                onBlur={() => setIconTouched(true)}
                placeholder="🧾"
                aria-label={t("categories.icon")}
                invalid={showIconError}
                aria-describedby={showIconError ? "category-icon-error" : undefined}
                style={{ width: 72, fontSize: 22, textAlign: "center", lineHeight: 1.2 }}
              />
              <FormText style={{ fontSize: "var(--fs-caption)" }}>{t("categories.iconHint")}</FormText>
            </div>
            {showIconError && (
              <div id="category-icon-error" className="invalid-feedback d-block mt-n1 mb-2">
                {t(iconError)}
              </div>
            )}

            <div className="d-flex flex-wrap gap-1">
              {ICON_CHOICES.map((choice) => (
                <button
                  key={choice}
                  type="button"
                  onClick={() => setIcon(choice)}
                  aria-pressed={icon === choice}
                  style={{
                    width: 38,
                    height: 38,
                    fontSize: 18,
                    lineHeight: 1,
                    cursor: "pointer",
                    borderRadius: "var(--radius-icon)",
                    background: icon === choice ? "var(--brand-soft)" : "var(--color-background-secondary)",
                    border: `1px solid ${icon === choice ? "var(--brand)" : "transparent"}`,
                  }}
                >
                  {choice}
                </button>
              ))}
            </div>
          </FormGroup>
        </ModalBody>

        {/* Ακύρωση / Πίσω on the left, the way forward on the right; a delete would go
            first on the left with the rule between them (rule 15b, `DialogFooter`). */}
        <DialogFooter
          back={
            <ActionButton type="button" intent="cancel" onClick={onClose} disabled={isSaving}>
              {t("common.cancel")}
            </ActionButton>
          }
        >
          <UnchangedHint show={unchanged} />
          {/* Pressable with something missing (R45): the submit marks the fields, which say what they need. */}
          <ActionButton type="submit" intent="save" disabled={isSaving || unchanged}>
            {isSaving ? t("common.saving") : category ? t("common.save") : t("categories.create")}
          </ActionButton>
        </DialogFooter>
      </form>
    </Modal>
  );
}

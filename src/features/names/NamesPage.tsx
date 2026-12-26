import { useTranslation } from "react-i18next";
import { PageShell } from "../../shared/components/PageShell";
import { PageHeader } from "../../shared/components/PageHeader";
import CategoryManager from "../categories/CategoryManager";
import { PayeesTab } from "./PayeesTab";
import { useCurrentPageAdd } from "../../shared/hooks/usePageAdd";

/** Which of the two pages this is — one route each (`/names/payees`, `/names/categories`). */
export type NamesView = "payees" | "categories";

/**
 * «Δικαιούχοι» and «Κατηγορίες»: the names the records are filed by, one route each; the old addresses are sent on by
 * `NamesRedirect`. Each page registers its own add (`usePageAdd`), which the header and the floating «+» both offer.
 */
export function NamesPage({ view = "payees" }: { view?: NamesView } = {}) {
  const { t } = useTranslation();
  // What the page below registered — its label and its form.
  const pageAdd = useCurrentPageAdd();

  return (
    <PageShell>
      {/* Each page is titled by what it lists: one heading for both would name the wrong thing. */}
      <PageHeader
        title={t(view === "categories" ? "names.pageCategories" : "names.pagePayees")}
        subtitle={t(view === "categories" ? "names.subtitleCategories" : "names.subtitlePayees")}
        addLabel={pageAdd?.label}
        onAdd={pageAdd?.onAdd}
      />
      {view === "categories" ? <CategoryManager /> : <PayeesTab />}
    </PageShell>
  );
}

export default NamesPage;

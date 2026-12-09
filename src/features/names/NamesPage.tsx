import { useTranslation } from "react-i18next";
import { PageShell } from "../../shared/components/PageShell";
import { PageHeader } from "../../shared/components/PageHeader";
import CategoryManager from "../categories/CategoryManager";
import { PayeesTab } from "./PayeesTab";
import { useCurrentPageAdd } from "../../shared/hooks/usePageAdd";

/** Which of the two pages this is — one route each (`/names/payees`, `/names/categories`). */
export type NamesView = "payees" | "categories";

/**
 * «Δικαιούχοι» and «Κατηγορίες»: the names the records are filed by —
 * who was paid, and under what.
 *
 * Two entries of the menu, one route each (owner, 2026-12-09: «2 ξεχωριστά
 * paths»); they were tabs under «Συναλλαγές», then one entry opening into the
 * two. The old addresses are sent to the right page by `NamesRedirect`.
 *
 * Each page registers its own add (`usePageAdd`), and the header wears it as
 * every other page does — the square «+» pinned left (owner, 2026-12-09: «όπως
 * τα άλλα tabs … το icon top να κάνει add»), the floating «+» offering it too.
 */
export function NamesPage({ view = "payees" }: { view?: NamesView } = {}) {
  const { t } = useTranslation();
  // What the page below registered — its label and its form.
  const pageAdd = useCurrentPageAdd();

  return (
    <PageShell>
      {/* Each page is titled by what it lists (owner, 2026-11-24): since they
          became two pages, one heading over a list of only one
          of them says the wrong thing. */}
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

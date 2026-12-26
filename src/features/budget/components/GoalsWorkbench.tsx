import { useId, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { ActionButton } from "../../../shared/buttons";
import { useTranslation } from "react-i18next";
import type { IconType } from "react-icons";
import { FiFilter, FiGrid, FiLayers, FiList, FiPieChart } from "react-icons/fi";
import { SearchInput } from "../../../shared/components/SearchInput";
import { SkeletonCardGrid, SkeletonRows } from "../../../shared/components/Skeletons";
import { PageWaiting } from "../../../shared/components/PageWaiting";
import type { PageLoad } from "../../../shared/hooks/usePageLoad";
import { PageTabs } from "../../../shared/components/PageTabs";
import { PageHeader } from "../../../shared/components/PageHeader";
import { pageTabIds } from "../../../shared/utils/pageTabIds";
import { GoalPickMenu } from "./GoalPickMenu";
import { GROUP_BY_OPTIONS } from "./goalGrouping";
import { countByStatus, filterGoals, type GoalStatusOption } from "./goalOverview";
import { GOAL_TABS, useGoalTab, type GoalTab } from "./useGoalTab";
import styles from "./css/GoalsWorkbench.module.css";
import type { GoalGroupBy } from "./goalGrouping";
import type { InvestmentGoalWithStats } from "../../../shared/types/IndexTypes";
import { RowsShift } from "../../../shared/motion/RowsShift";

// The chrome both goal screens sit in: heading, then three tabs —
// «Επισκόπηση · Κάρτες · Λίστα».
//
// Each tab stands on its own. The overview is the screen's figures; the cards
// and the list each have their own search and their own «Όλοι ▾», so looking
// for one goal in the list does not leave the cards filtered behind it. The tab
// is in the address and remembered on the device (`useGoalTab`).

const TAB_LABEL: Record<GoalTab, string> = {
  overview: "goals.tabOverview",
  cards: "goals.tabCards",
  list: "goals.tabList",
};
const TAB_ICON: Record<GoalTab, IconType> = { overview: FiPieChart, cards: FiGrid, list: FiList };

/** What a tab of goals keeps of its own: what is typed and which status. */
interface BrowseState {
  search: string;
  status: string;
}

export interface GoalsWorkbenchProps {
  /** «goals» or «investments»: the keys the tab and the stacks are remembered under. */
  screen: string;
  title: string;
  subtitle: string;
  /** The add's words — «Νέος στόχος» / «Νέα επένδυση»: the «+» the header draws, left. */
  addLabel: string;
  onAdd: () => void;
  /** This screen's goals, every status. */
  goals: InvestmentGoalWithStats[];
  /**
   * Where the goals stand (`usePageLoad`): the skeleton, the page, or — still
   * nothing after the skeleton's time — a quiet line in every tab (the add stays).
   */
  load: PageLoad;
  /** The «Όλοι ▾» choices, the first being where a tab starts. */
  statuses: GoalStatusOption[];
  /** The «Επισκόπηση» tab, whole. */
  overview: ReactNode;
  searchPlaceholder: string;
  /** Which dimensions this screen can stack by — deadlines mean nothing on a recurring one. */
  groupOptions: GoalGroupBy[];
  groupBy: GoalGroupBy;
  onGroupBy: (by: GoalGroupBy) => void;
  /** `status` is the status filter picked («paused» lists only paused ones). */
  renderCards: (goals: InvestmentGoalWithStats[], status: string) => ReactNode;
  renderList: (goals: InvestmentGoalWithStats[]) => ReactNode;
  /** What an empty tab says, when nothing is searched and every status is shown. */
  empty: ReactNode;
}

export function GoalsWorkbench({
  screen,
  title,
  subtitle,
  addLabel,
  onAdd,
  goals,
  load,
  statuses,
  overview,
  searchPlaceholder,
  groupOptions,
  groupBy,
  onGroupBy,
  renderCards,
  renderList,
  empty,
}: GoalsWorkbenchProps) {
  const { t } = useTranslation();
  const base = useId();
  const [tab, setTab] = useGoalTab(screen);
  const start: BrowseState = { search: "", status: statuses[0]?.id ?? "" };
  const [browse, setBrowse] = useState<Record<Exclude<GoalTab, "overview">, BrowseState>>({ cards: start, list: start });

  const counts = useMemo(() => countByStatus(goals, statuses), [goals, statuses]);
  const statusPicks = useMemo(() => statuses.map((s) => ({ id: s.id, label: s.label, count: counts[s.id] })), [statuses, counts]);
  const groupPicks = useMemo(
    () => GROUP_BY_OPTIONS.filter((option) => groupOptions.includes(option.value)).map((option) => ({ id: option.value, label: t(option.labelKey) })),
    [groupOptions, t],
  );

  const panel = (which: GoalTab, body: ReactNode) => {
    const ids = pageTabIds(base, which);
    return (
      <div role="tabpanel" id={ids.panel} aria-labelledby={ids.tab} tabIndex={0} className={styles.panel}>
        {body}
      </div>
    );
  };

  const browseTab = (which: Exclude<GoalTab, "overview">) => {
    if (load === "waiting") return <PageWaiting />;
    const state = browse[which];
    const set = (patch: Partial<BrowseState>) => setBrowse((prev) => ({ ...prev, [which]: { ...prev[which], ...patch } }));
    const option = statuses.find((s) => s.id === state.status) ?? statuses[0];
    const shown = filterGoals(goals, option, state.search);
    const searching = state.search.trim().length > 0;
    const narrowed = option !== statuses[0];

    return (
      <>
        {/* The row follows the page down from a tablet up: twenty goals is four
            screens, and coming back to the top to search again is the reason
            nobody does. Phones keep it in place — the height is the scarce thing. */}
        <div className={styles.controls}>
          <div className={styles.toolbar}>
            <div className={styles.search}>
              <SearchInput value={state.search} onChange={(search) => set({ search })} placeholder={searchPlaceholder} />
            </div>
            <GoalPickMenu label={t("goals.statusLabel")} value={option?.id ?? ""} options={statusPicks} onChange={(status) => set({ status })} icon={FiFilter} />
            {which === "list" && groupPicks.length > 1 && (
              <GoalPickMenu label={t("goals.groupBy")} value={groupBy} options={groupPicks} onChange={(by) => onGroupBy(by as GoalGroupBy)} icon={FiLayers} compact />
            )}
          </div>
          {searching && <p className={styles.results}>{t("investments.showingResults", { count: shown.length })}</p>}
        </div>

        {load === "loading" ? (
          which === "cards" ? (
            <SkeletonCardGrid count={6} />
          ) : (
            <SkeletonRows count={6} />
          )
        ) : shown.length > 0 ? (
          <RowsShift by={`${option?.id ?? ""}|${state.search}|${groupBy}`}>{which === "cards" ? renderCards(shown, option?.id ?? "") : renderList(shown)}</RowsShift>
        ) : searching || narrowed ? (
          <div className={styles.empty}>
            <p className="fw-medium mb-2">{searching ? t("investments.noResultsFor", { query: state.search.trim() }) : t("goals.noneWithStatus", { status: option?.label ?? "" })}</p>
            {narrowed && (
              <ActionButton intent="secondary" size="sm" onClick={() => set({ status: statuses[0].id })}>
                {t("goals.showAllStatuses", { status: statuses[0].label })}
              </ActionButton>
            )}
          </div>
        ) : (
          empty
        )}
      </>
    );
  };

  return (
    <>
      {/* The shared header band (`PageHeader`): the «+» pinned left, the title
          beside it, and the three tabs as the band's own base.
          `goal-views` and each tab's `data-view` are what the demo's guided tour
          presses to put the cards on screen before it points at one. */}
      <PageHeader title={title} subtitle={subtitle} addLabel={addLabel} onAdd={onAdd}>
        <PageTabs
          base={base}
          label={title}
          tabs={GOAL_TABS.map((id) => ({ id, label: t(TAB_LABEL[id]), icon: TAB_ICON[id] }))}
          value={tab}
          onChange={setTab}
          data-tour="goal-views"
        />
      </PageHeader>

      {tab === "overview" && panel("overview", load === "waiting" ? <PageWaiting /> : overview)}
      {tab === "cards" && panel("cards", browseTab("cards"))}
      {tab === "list" && panel("list", browseTab("list"))}
    </>
  );
}

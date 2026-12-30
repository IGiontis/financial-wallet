import { useId, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { ActionButton } from "../../../shared/buttons";
import { useTranslation } from "react-i18next";
import type { IconType } from "react-icons";
import { FiFilter, FiGrid, FiLayers, FiList, FiPieChart } from "react-icons/fi";
import { SearchInput } from "../../../shared/components/SearchInput";
import { PageWaiting } from "../../../shared/components/PageWaiting";
import type { PageLoad } from "../../../shared/hooks/usePageLoad";
import { PageTabs } from "../../../shared/components/PageTabs";
import { ViewSwitch } from "../../../shared/components/ViewSwitch";
import { PageHeader } from "../../../shared/components/PageHeader";
import { pageTabIds } from "../../../shared/utils/pageTabIds";
import { GoalPickMenu } from "./GoalPickMenu";
import { GROUP_BY_OPTIONS } from "./goalGrouping";
import { countByStatus, filterGoals, goalYears, inYear, type GoalStatusOption } from "./goalOverview";
import { usePageTab } from "../../../shared/hooks/usePageTab";
import { PAGE_TABS, type PageTabOf } from "../../../shared/utils/pageTabLists";
import { GoalsSkeleton, YearsBar, type GoalScreen } from "./GoalsSkeleton";
import styles from "./css/GoalsWorkbench.module.css";
import type { GoalGroupBy } from "./goalGrouping";
import type { InvestmentGoalWithStats } from "../../../shared/types/IndexTypes";
import { RowsShift } from "../../../shared/motion/RowsShift";

// What both goal screens sit in: the heading and three tabs. The cards and the list each keep their own search and
// «Όλοι ▾». The tab is in the address (`usePageTab`).

type GoalTab = PageTabOf<"goals">;

const TAB_LABEL: Record<GoalTab, string> = {
  overview: "goals.tabOverview",
  cards: "goals.tabCards",
  list: "goals.tabList",
};
const TAB_ICON: Record<GoalTab, IconType> = { overview: FiPieChart, cards: FiGrid, list: FiList };

/** What a tab of goals keeps of its own: what is typed, which status and which year. */
interface BrowseState {
  search: string;
  status: string;
  year: string;
}

export interface GoalsWorkbenchProps {
  /** «goals» or «investments»: the keys the stacks are remembered under. */
  screen: GoalScreen;
  title: string;
  subtitle: string;
  /** The add's words — «Νέος στόχος» / «Νέα επένδυση»: the «+» the header draws, left. */
  addLabel: string;
  onAdd: () => void;
  /** This screen's goals, every status. */
  goals: InvestmentGoalWithStats[];
  /** Where the goals stand (`usePageLoad`): the skeleton, the page, or a quiet line in every tab. The add stays. */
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
  const [tab, setTab] = usePageTab(PAGE_TABS.goals);
  const start: BrowseState = { search: "", status: statuses[0]?.id ?? "", year: "all" };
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
    const kept = option ? goals.filter(option.test) : goals;
    const years = goalYears(kept);
    const year = years.includes(state.year) ? state.year : "all";
    const shown = filterGoals(inYear(kept, year), undefined, state.search);
    const searching = state.search.trim().length > 0;
    const narrowed = option !== statuses[0];

    return (
      <>
        {/* The row follows the page down from a tablet up; on phones it stays in place, where height is scarce. */}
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
          {load === "loading" && <YearsBar screen={screen} />}
          {years.length > 0 && load !== "loading" && (
            <ViewSwitch
              className={styles.years}
              label={t("goals.yearLabel")}
              options={[{ id: "all", label: t("goals.yearAll") }, ...years.map((id) => ({ id, label: id === "none" ? t("goals.yearNone") : id }))]}
              value={year}
              onChange={(picked) => set({ year: picked })}
            />
          )}
          {searching && <p className={styles.results}>{t("investments.showingResults", { count: shown.length })}</p>}
        </div>

        {load === "loading" ? (
          <GoalsSkeleton screen={screen} tab={which} />
        ) : shown.length > 0 ? (
          <RowsShift by={`${option?.id ?? ""}|${year}|${state.search}|${groupBy}`}>{which === "cards" ? renderCards(shown, option?.id ?? "") : renderList(shown)}</RowsShift>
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
      {/* `goal-views` and each tab's `data-view` are what the demo's guided tour presses to put the cards on screen. */}
      <PageHeader title={title} subtitle={subtitle} addLabel={addLabel} onAdd={onAdd}>
        <PageTabs
          base={base}
          label={title}
          tabs={PAGE_TABS.goals.map((id) => ({ id, label: t(TAB_LABEL[id]), icon: TAB_ICON[id] }))}
          value={tab}
          onChange={setTab}
          data-tour="goal-views"
        />
      </PageHeader>

      {tab === "overview" && panel("overview", load === "loading" ? <GoalsSkeleton screen={screen} tab="overview" /> : load === "waiting" ? <PageWaiting /> : overview)}
      {tab === "cards" && panel("cards", browseTab("cards"))}
      {tab === "list" && panel("list", browseTab("list"))}
    </>
  );
}

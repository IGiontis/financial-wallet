import { useTranslation } from "react-i18next";
import { ViewSwitch } from "../../../shared/components/ViewSwitch";
import { FiBarChart2, FiCalendar, FiList } from "react-icons/fi";
import type { BillView } from "../billViews";
import type { IconType } from "react-icons";

/** The three views (`billViews.ts`): the list, this month, the year. */
const VIEW_BUTTONS: { id: BillView; icon: IconType; label: string }[] = [
  { id: "list", icon: FiList, label: "bills.viewList" },
  { id: "month", icon: FiCalendar, label: "bills.viewTimeline" },
  { id: "year", icon: FiBarChart2, label: "bills.viewYear" },
];

/** «Λίστα · Ο μήνας · Η χρονιά» — the same bills, three ways. */
export function BillViewToggle({ view, onChange }: { view: BillView; onChange: (view: BillView) => void }) {
  const { t } = useTranslation();

  return (
    <ViewSwitch
      label={t("bills.viewLabel")}
      value={view}
      onChange={onChange}
      stackOnPhone
      options={VIEW_BUTTONS.map(({ id, icon, label }) => ({ id, icon, label: t(label) }))}
    />
  );
}

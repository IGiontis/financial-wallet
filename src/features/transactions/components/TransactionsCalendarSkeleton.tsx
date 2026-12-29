import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { InfoLegend, type LegendEntry } from "../../../shared/components/InfoLegend";
import { dayKey } from "../../calendar/components/dayKey";
import { MonthCalendarSkeleton } from "../../calendar/components/MonthCalendarSkeleton";
import calendarStyles from "../../calendar/css/CalendarPage.module.css";

// The transactions' calendar until the records come. The route loader draws it too (`lib/routeSkeletons`), so nothing here
// may load the page.

/** What the month is made of, and its key: needs no records, so it is there while they load. */
export function TransactionsCalendarScope() {
  const { t } = useTranslation();
  return (
    <>
      <p className={calendarStyles.scope}>{t("transactions.calendar.scope")}</p>
      <InfoLegend title={t("calendar.keyTitle")} entries={transactionKey(t)}>
        <p>{t("transactions.calendar.keySign")}</p>
      </InfoLegend>
    </>
  );
}

export const TransactionsCalendarSkeleton = () => <MonthCalendarSkeleton scope={<TransactionsCalendarScope />} sub={false} />;

/** The colours this calendar uses, drawn with the classes a day itself uses. */
const transactionKey = (t: TFunction): LegendEntry[] => [
  dayKey("in", { in: "todo" }, t("transactions.calendar.keyIn")),
  dayKey("out", { out: "todo" }, t("transactions.calendar.keyOut")),
  dayKey("both", { in: "todo", out: "todo" }, t("transactions.calendar.keyBoth")),
  dayKey("today", { today: true }, t("calendar.keyToday")),
];

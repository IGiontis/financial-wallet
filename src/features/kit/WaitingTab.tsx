import { PageWaiting } from "../../shared/components/PageWaiting";
import { SkeletonCard, SkeletonCardGrid, SkeletonChartCard, SkeletonHeading, SkeletonRows, SkeletonSummary, SkeletonTable, SkeletonTabs } from "../../shared/components/Skeletons";
import { KitPart } from "./KitPart";

/** What stands where the content is still on its way. */
export function WaitingTab() {
  return (
    <>
      <KitPart title="Καρτέλες και τίτλος που έρχονται">
        <SkeletonTabs />
        <div className="mt-3">
          <SkeletonHeading />
        </div>
      </KitPart>
      <KitPart title="Κάρτα με γραμμές">
        <SkeletonCard>
          <SkeletonRows count={3} />
        </SkeletonCard>
      </KitPart>
      <KitPart title="Γράφημα που έρχεται">
        <SkeletonChartCard height={160} />
      </KitPart>
      <KitPart title="Πίνακας που έρχεται">
        <SkeletonTable rows={4} alignEnd={[3]} />
      </KitPart>
      <KitPart title="Σύνοψη που έρχεται" wide>
        <SkeletonSummary />
      </KitPart>
      <KitPart title="Κάρτες που έρχονται" wide>
        <SkeletonCardGrid count={3} />
      </KitPart>
      <KitPart title="Μετά από 8 δευτερόλεπτα" note="Ούτε λάθος ούτε «δεν έχεις τίποτα»: τα στοιχεία συνεχίζουν να έρχονται.">
        <PageWaiting />
      </KitPart>
    </>
  );
}

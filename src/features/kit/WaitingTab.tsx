import { PageWaiting } from "../../shared/components/PageWaiting";
import { FiTrendingDown, FiTrendingUp } from "react-icons/fi";
import { HeroSkeleton } from "../../shared/components/HeroCard";
import { ManageListSkeleton } from "../../shared/components/ManageList";
import { MoneyTilesSkeleton } from "../../shared/components/MoneyTile";
import { SkeletonCard, SkeletonControl, SkeletonForm, SkeletonRows, SkeletonTabs, SkeletonTitle } from "../../shared/components/Skeletons";
import { PageSummarySkeleton } from "../../shared/components/PageSummary";
import { KitPart } from "./KitPart";

/** What stands where the content is still on its way. */
export function WaitingTab() {
  return (
    <>
      <KitPart title="Καρτέλες και τίτλος που έρχονται">
        <SkeletonTabs />
        <div className="mt-3">
          <SkeletonTitle title="Χρωστάω" value />
          <SkeletonTitle value />
        </div>
      </KitPart>
      <KitPart title="Κάρτα με γραμμές">
        <SkeletonCard>
          <SkeletonRows count={3} />
        </SkeletonCard>
      </KitPart>
      <KitPart title="Γραμμές ποσών και μερίδια">
        <SkeletonRows icon={false} sub={false} count={3} />
        <div className="mt-3">
          <SkeletonRows track count={3} />
        </div>
      </KitPart>
      <KitPart title="Φόρμα που έρχεται">
        <SkeletonForm steps={4} fields={2} />
        <SkeletonControl width={160} />
      </KitPart>
      <KitPart title="Κεντρικό ποσό που έρχεται">
        <HeroSkeleton label="Διαθέσιμα για ξόδεμα" bar lines={2} />
      </KitPart>
      <KitPart title="Κουτιά ποσών που έρχονται">
        <MoneyTilesSkeleton tiles={[{ label: "Μπήκαν", icon: FiTrendingUp }, { label: "Βγήκαν", icon: FiTrendingDown }]} across={2} />
      </KitPart>
      <KitPart title="Σύνοψη που έρχεται" wide>
        <PageSummarySkeleton name="Δεκέμβριος" titles={{ tiles: ["Επόμενος μήνας", "Μέσος μήνας"], ahead: "Οι επόμενοι 12 μήνες" }} />
      </KitPart>
      <KitPart title="Διαχείριση που έρχεται" wide>
        <ManageListSkeleton rows={3} />
      </KitPart>
      <KitPart title="Μετά από 8 δευτερόλεπτα" note="Ούτε λάθος ούτε «δεν έχεις τίποτα»: τα στοιχεία συνεχίζουν να έρχονται.">
        <PageWaiting />
      </KitPart>
    </>
  );
}

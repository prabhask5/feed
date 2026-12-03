import { Explore } from "@/components/journal/explore";
import { Shell } from "@/components/ui/shell";

/** The doorways back into the journal (spec 11). Everything behind them is read on the device. */
export default function Page() {
  return (
    <Shell journal tab="explore">
      <Explore />
    </Shell>
  );
}

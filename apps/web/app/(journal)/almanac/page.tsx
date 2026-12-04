import { JournalAlmanac } from "@/components/journal/almanac-page";
import { Shell } from "@/components/ui/shell";

/** The almanac (spec 12). What it counts is counted on the device: this page holds none of it. */
export default function Page() {
  return (
    <Shell journal tab="almanac">
      <JournalAlmanac />
    </Shell>
  );
}

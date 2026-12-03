import { SearchScreen } from "@/components/journal/search";
import { Shell } from "@/components/ui/shell";

/** Search (spec 11). What it finds is read on the device, from the device: this page holds none of it. */
export default function Page() {
  return (
    <Shell journal tab="search">
      <SearchScreen />
    </Shell>
  );
}

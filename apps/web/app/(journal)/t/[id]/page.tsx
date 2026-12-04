import { Home } from "@/components/journal/home";
import { Shell } from "@/components/ui/shell";

/**
 * A thought's own address. It is the journal's page with that thought open on it: the page
 * reads which from the address, on the device, so this holds nothing of the thought.
 */
export default function Page() {
  return (
    <Shell journal tab="write">
      <Home />
    </Shell>
  );
}

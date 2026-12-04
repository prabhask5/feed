import { Home } from "@/components/journal/home";
import { Shell } from "@/components/ui/shell";

/** The journal. What it shows is read on the device, from the device: this page holds none of it. */
export default function Page() {
  return (
    <Shell journal tab="write">
      <Home />
    </Shell>
  );
}

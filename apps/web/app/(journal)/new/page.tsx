import { NewThought } from "@/components/journal/new";
import { Shell } from "@/components/ui/shell";

/** `/new?text=…` (spec 13): the composer, with words handed over from somewhere else. */
export default function Page() {
  return (
    <Shell bare>
      <NewThought />
    </Shell>
  );
}

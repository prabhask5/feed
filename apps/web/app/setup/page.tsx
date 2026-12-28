import { Setup } from "@/components/edition/setup";
import { DEMO_SCRIPT } from "@/lib/demo/door";

export default function Page() {
  return (
    <main>
      {/* With demo mode on, this is the demo\'s too. */}
      <script dangerouslySetInnerHTML={{ __html: DEMO_SCRIPT }} />
      <Setup />
    </main>
  );
}

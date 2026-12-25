import { App } from "@/components/edition/app";
import { TODAY_SCRIPT } from "@/components/edition/write";
import { LOCK_SCRIPT } from "@/lib/client/lock";
import { DEMO_SCRIPT } from "@/lib/demo/door";
import { ARRIVE_SCRIPT } from "@/lib/edition/arrive";

/**
 * The app. Every address of it is this page (`rewrites` in next.config.ts), and what it shows is
 * read on the device, from the device: this page holds none of it.
 */
export default function Page() {
  return (
    <main>
      {/* Before anything: in the demo, nothing of the owner's is within reach. */}
      <script dangerouslySetInnerHTML={{ __html: DEMO_SCRIPT }} />
      {/* Before anything is painted: a locked app shows its cover from the first frame, */}
      <script dangerouslySetInnerHTML={{ __html: LOCK_SCRIPT }} />
      {/* and a page that is about to open out of another is not there before it does. */}
      <script dangerouslySetInnerHTML={{ __html: ARRIVE_SCRIPT }} />
      <App />
      {/* And the paper and the date are today's. */}
      <script dangerouslySetInnerHTML={{ __html: TODAY_SCRIPT }} />
    </main>
  );
}

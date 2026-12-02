import type { ReactNode } from "react";
import { LockGate } from "@/components/auth/lock-gate";
import { DRAFT_SCRIPT } from "@/lib/client/draft";
import { LOCK_SCRIPT } from "@/lib/client/lock";

/** The journal's own pages, which are behind the lock of the app (spec 05). */
export default function JournalLayout({ children }: { children: ReactNode }) {
  return (
    <>
      {/* Before anything is painted: a locked app shows its cover from the first frame. */}
      <script dangerouslySetInnerHTML={{ __html: LOCK_SCRIPT }} />
      {/* And a draft that will be put back in the composer has its room from the first frame. */}
      <script dangerouslySetInnerHTML={{ __html: DRAFT_SCRIPT }} />
      <LockGate>{children}</LockGate>
    </>
  );
}

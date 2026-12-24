import type { Metadata } from "next";
import { App } from "@/components/edition/app";
import { TODAY_SCRIPT } from "@/components/edition/write";
import { ARRIVE_SCRIPT } from "@/lib/edition/arrive";

export const metadata: Metadata = { title: "Feed — demo" };

/** The real app on an invented journal, made in the browser when it is opened. */
export default function Demo() {
  return (
    <main>
      <script dangerouslySetInnerHTML={{ __html: ARRIVE_SCRIPT }} />
      <App />
      <script dangerouslySetInnerHTML={{ __html: TODAY_SCRIPT }} />
    </main>
  );
}

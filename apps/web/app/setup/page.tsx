import type { Metadata } from "next";
import { Setup } from "@/components/edition/setup";

export const metadata: Metadata = { title: "Feed — Setup" };

export default function Page() {
  return (
    <main>
      <Setup />
    </main>
  );
}

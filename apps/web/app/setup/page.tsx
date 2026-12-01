import type { Metadata } from "next";
import { Setup } from "@/components/auth/setup";
import { Shell } from "@/components/ui/shell";

export const metadata: Metadata = { title: "Feed — Setup" };

export default function Page() {
  return (
    <Shell bare>
      <Setup />
    </Shell>
  );
}

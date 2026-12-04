import type { Metadata } from "next";
import { Feed } from "@/components/feed/feed";
import { Shell } from "@/components/ui/shell";

export const metadata: Metadata = { title: "Feed — demo" };

/** The real interface on an invented archive, made in the browser and gone when it closes. */
export default function Demo() {
  return (
    <Shell tab="write">
      <Feed />
    </Shell>
  );
}

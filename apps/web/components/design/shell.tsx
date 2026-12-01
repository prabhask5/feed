import Link from "next/link";
import { type ReactNode } from "react";
import { Doodle } from "@/components/paper/ink";
import { LOOK, type Screen } from "./look";

const TOOLS: { icon: string; label: string; screen: Screen }[] = [
  { icon: "pencil", label: "Write", screen: "compose" },
  { icon: "magnifier", label: "Search", screen: "search" },
  { icon: "compass", label: "Explore", screen: "places" },
  { icon: "book", label: "Almanac", screen: "almanac" },
  { icon: "gear", label: "Settings", screen: "lock" },
];

/** The desk, the tool tray and the open page that every screen sits on. */
export function Shell({
  night = false,
  bare = false,
  children,
}: {
  night?: boolean;
  /** No tray: the lock screen shows only the cover. */
  bare?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="dz" data-theme={night ? "night" : "day"}>
      <div className="desk">
        {!bare && (
          <nav
            className={`tray stock stock-${LOOK.page[night ? "night" : "day"]}`}
            aria-label="Main"
          >
            {TOOLS.map((tool, i) => (
              <Link key={tool.icon} href={`/design/${tool.screen}`} aria-label={tool.label}>
                <Doodle name={tool.icon} seed={i + 11} tool={"chalk"} size={30} />
              </Link>
            ))}
          </nav>
        )}
        <main className={`book stock stock-${LOOK.page[night ? "night" : "day"]}`}>{children}</main>
      </div>
    </div>
  );
}

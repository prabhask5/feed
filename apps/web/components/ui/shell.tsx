import Link from "next/link";
import { type ReactNode } from "react";
import { Doodle } from "@/components/paper/ink";
import { LOOK } from "@/lib/look";

const TOOLS = [
  { icon: "pencil", label: "Write", href: "/demo" },
  { icon: "magnifier", label: "Search", href: "/design/search" },
  { icon: "compass", label: "Explore", href: "/design/places" },
  { icon: "book", label: "Almanac", href: "/design/almanac" },
  { icon: "gear", label: "Settings", href: "/design/lock" },
];

/** The desk, the tool tray and the open page that every screen sits on. */
export function Shell({
  night,
  bare = false,
  children,
}: {
  /** Black paper whatever the system says. Left out, the page follows the system. */
  night?: boolean;
  /** No tray: the lock screen shows only the cover. */
  bare?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="sketchbook" data-theme={night ? "night" : undefined}>
      <div className="desk">
        {!bare && (
          <nav className="tray stock stock-page" aria-label="Main">
            {TOOLS.map((tool, i) => (
              <Link key={tool.icon} href={tool.href} aria-label={tool.label} prefetch={false}>
                <Doodle name={tool.icon} seed={i + 11} tool={LOOK.tool} size={30} />
              </Link>
            ))}
          </nav>
        )}
        <main className="book stock stock-page">{children}</main>
      </div>
    </div>
  );
}

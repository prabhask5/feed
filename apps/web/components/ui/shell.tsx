import { type ReactNode } from "react";
import { JOURNAL_TOOLS, TabBar, type TabName, type Tool } from "./tab-bar";

/** The design's screens and the demo lead to one another. */
const DESIGN_TOOLS: Tool[] = [
  { icon: "pencil", label: "write", href: "/demo" },
  { icon: "magnifier", label: "search", href: "/design/search" },
  { icon: "compass", label: "explore", href: "/design/places" },
  { icon: "book", label: "almanac", href: "/design/almanac" },
  { icon: "gear", label: "settings", href: "/design/lock" },
];

/** The desk, the tool tray and the open page that every screen sits on. */
export function Shell({
  night,
  bare = false,
  journal = false,
  tab,
  children,
}: {
  /** Which of the bar's tools this page is. */
  tab?: TabName;
  /** The journal's own pages: the bar leads to them, and to the journal's settings. */
  journal?: boolean;
  /** Black paper whatever the system says. Left out, the page follows the system. */
  night?: boolean;
  /** No tray: the lock screen shows only the cover. */
  bare?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="sketchbook" data-theme={night ? "night" : undefined}>
      <div className="desk">
        {!bare && <TabBar tools={journal ? JOURNAL_TOOLS : DESIGN_TOOLS} current={tab} />}
        <main className="book stock stock-page">{children}</main>
      </div>
    </div>
  );
}

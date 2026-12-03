// The bar every screen of the journal is reached from: on a phone a floating strip of paper
// at the foot of the page, on a wide screen a rail beside the book. Each tool is drawn by
// the toolkit and named in plain letters; the one whose page is open sits on a wash of paint.
//
// Drawn on the server: the page is sent with its bar already in it, and none of the
// toolkit is fetched to draw five tools.
import { Doodle } from "@/components/paper/ink";
import { LOOK } from "@/lib/look";
import { SettingsTab } from "./settings-tab";

export type TabName = "write" | "search" | "explore" | "almanac" | "settings";
export interface Tool {
  icon: "pencil" | "magnifier" | "compass" | "book" | "gear";
  label: TabName;
  /** Where it leads. Left out: it asks the journal's page for its settings. */
  href?: string;
}

/** The journal's own tools. Settings is a sheet of the journal's page, wherever it is asked for. */
export const JOURNAL_TOOLS: Tool[] = [
  { icon: "pencil", label: "write", href: "/" },
  { icon: "magnifier", label: "search", href: "/search" },
  { icon: "compass", label: "explore", href: "/explore" },
  { icon: "book", label: "almanac", href: "/almanac" },
  { icon: "gear", label: "settings" },
];

const FADE =
  "@view-transition{navigation:auto}@media (prefers-reduced-motion:reduce){@view-transition{navigation:none}}";

export function TabBar({ tools, current }: { tools: Tool[]; current?: TabName }) {
  return (
    <nav className="tabbar" aria-label="Main">
      {/* The pages with the bar fade into one another, the bar staying where it is; a page
          without it (sign-in, setup, the lock) is gone to at once. None of it for those who
          ask for less motion. */}
      <style>{FADE}</style>
      {tools.map((tool, i) => {
        const inside = (
          <>
            <Doodle name={tool.icon} seed={i + 11} tool={LOOK.tool} size={26} />
            <span aria-hidden="true">{tool.label}</span>
          </>
        );
        return tool.href ? (
          <a
            key={tool.label}
            className="tab"
            href={tool.href}
            aria-label={tool.label}
            aria-current={tool.label === current ? "page" : undefined}
          >
            {inside}
          </a>
        ) : (
          <SettingsTab key={tool.label}>{inside}</SettingsTab>
        );
      })}
    </nav>
  );
}

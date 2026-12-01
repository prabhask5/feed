import Link from "next/link";
import { type ReactNode } from "react";
import { Doodle } from "@/components/paper/ink";
import { type Direction, type Screen } from "./directions";

const TOOLS: { icon: string; label: string; screen: Screen }[] = [
  { icon: "pencil", label: "Write", screen: "compose" },
  { icon: "magnifier", label: "Search", screen: "search" },
  { icon: "compass", label: "Explore", screen: "places" },
  { icon: "book", label: "Almanac", screen: "almanac" },
  { icon: "gear", label: "Settings", screen: "lock" },
];

/** The desk, the tool tray and the open page that every screen of a direction sits on. */
export function Shell({
  direction,
  night = false,
  bare = false,
  children,
}: {
  direction: Direction;
  night?: boolean;
  /** No tray: the lock screen shows only the cover. */
  bare?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="dz" data-direction={direction.id} data-theme={night ? "night" : "day"}>
      <div className="desk">
        {!bare && (
          <nav className={`tray stock stock-${direction.page}`} aria-label="Main">
            {TOOLS.map((tool, i) => (
              <Link
                key={tool.icon}
                href={`/design/${direction.id}/${tool.screen}`}
                aria-label={tool.label}
              >
                <Doodle
                  name={tool.icon}
                  seed={i + 11}
                  tool={direction.tool === "chalk" ? "chalk" : "ink"}
                  size={30}
                />
              </Link>
            ))}
          </nav>
        )}
        <main
          className={`book stock stock-${night && direction.id === "c" ? "black" : direction.page}`}
        >
          {children}
        </main>
      </div>
    </div>
  );
}

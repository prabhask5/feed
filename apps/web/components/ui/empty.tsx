// Where there is nothing yet: a drawing on a wash of paint, a line to say so, and a line to
// say what would be here. Drawn on whichever side renders it; it holds no state.
import type { ReactNode } from "react";
import { Doodle } from "@/components/paper/ink";

export function Empty({
  icon,
  title,
  children,
  wash = 0,
}: {
  /** A drawing of the toolkit's. */
  icon: string;
  title: string;
  children?: ReactNode;
  /** Which of the five washes is under the drawing. */
  wash?: number;
}) {
  return (
    <div className="empty" style={{ "--wash": `var(--wash-${wash})` } as React.CSSProperties}>
      <span className="empty-art" aria-hidden="true">
        <Doodle name={icon} seed={wash + 61} tool="ink" size={64} />
      </span>
      <p className="empty-title">{title}</p>
      {children && <p className="empty-words">{children}</p>}
    </div>
  );
}

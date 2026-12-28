"use client";

// What the sheets of The Edition are made of (spec 23). The blank page is among them: what only the
// others need is in drawn.tsx, and is not on the way to the cursor.
import { type ButtonHTMLAttributes, type ReactNode, type Ref } from "react";

const PATHS = {
  pen: "M4 20l1-4.5L16.5 4a2 2 0 0 1 2.8 0l.7.7a2 2 0 0 1 0 2.8L8.5 19zM14.500 6l3.500 3.500",
  back: "M15 5l-7 7 7 7",
  down: "M6 9.500l6 6 6-6",
  on: "M9 5l7 7-7 7",
  paper: "M4 4h13v16H6a2 2 0 0 1-2-2zM17 9h3v9a2 2 0 0 1-2 2h-1M7.500 8h6M7.500 12h6M7.500 16h4",
  find: "M11 4.500a6.500 6.500 0 1 0 0 13a6.500 6.500 0 1 0 0-13M16 16l4.500 4.500",
  settings:
    "M4 7h9M17 7h3M4 17h3M11 17h9M13 7a2 2 0 1 0 4 0a2 2 0 1 0-4 0M7 17a2 2 0 1 0 4 0a2 2 0 1 0-4 0",
  passkey:
    "M5 8a4 4 0 1 0 8 0a4 4 0 1 0-8 0M2.500 20c0-4 3-6 6.500-6 1.300 0 2.500.3 3.500.8M14.700 13a2.800 2.800 0 1 0 5.600 0a2.800 2.800 0 1 0-5.600 0M17.500 15.800V21l1.600-1.300M17.500 18l1.600-1",
  plus: "M12 5v14M5 12h14",
  bin: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13",
} as const;

export const Icon = ({ name, ...data }: { name: keyof typeof PATHS; "data-paper-icon"?: true }) => (
  <svg className="icon" viewBox="0 0 24 24" aria-hidden="true" {...data}>
    <path d={PATHS[name]} />
  </svg>
);

type KeyProps = ButtonHTMLAttributes<HTMLButtonElement>;
/** A button. The one thing a sheet is for is `main`. */
export const Key = ({ main, ...props }: KeyProps & { main?: boolean }) => (
  <button type="button" className={main ? "key main" : "key"} {...props} />
);
export const TextKey = (props: KeyProps) => (
  <button type="button" className="text-key" {...props} />
);

export const Rule = ({ ref }: { ref?: Ref<HTMLDivElement> }) => (
  <div className="double-rule" data-rule ref={ref} />
);

/** A sheet of the stage. The stage alone decides which is on show: `hidden` is never set here again. */
export function Sheet({
  name,
  label,
  paper,
  bar,
  children,
  start,
}: {
  name: string;
  label: string;
  /** The day of the week whose paper it is on. */
  paper: number;
  bar?: ReactNode;
  children: ReactNode;
  /** It is what the stage opens on. */
  start?: boolean;
}) {
  return (
    <section
      className={`view ${name}-sheet paper-${paper}`}
      data-view={name}
      aria-label={label}
      tabIndex={-1}
      hidden={!start}
    >
      {/* It can be scrolled with the keys, whatever is on it. */}
      <div className="scroll" data-scroll tabIndex={0}>
        <div className="printed" data-body>
          {children}
        </div>
      </div>
      {bar && (
        <nav className="bar" aria-label={label} data-beside="there">
          {bar}
        </nav>
      )}
    </section>
  );
}

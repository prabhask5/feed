"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";

/** The blank space at the top of today's page, with the cursor already in it. */
export function Composer({
  draft = "",
  onStamp,
  tools,
  onChange,
  wordless = false,
  hint,
}: {
  draft?: string;
  onStamp: (text: string) => void;
  /** What sits beside the Stamp button: the place, the moment, the way to a sketch. */
  tools?: ReactNode;
  /** What the line above the field says instead of its usual words: what is being answered. */
  hint?: ReactNode;
  /** There is something to stamp besides words (a sketch): an empty field may be stamped. */
  wordless?: boolean;
  /** Called with what is in the field whenever the owner changes it, and how tall the field then is. */
  onChange?: (text: string, height: number) => void;
}) {
  const [text, setText] = useState("");
  const touched = useRef(false);
  // A draft is restored after the page is on screen: the shell the server sends holds no
  // thought. If the owner has begun to write in the meantime, what they wrote stays.
  useEffect(() => {
    if (!touched.current) setText(draft);
  }, [draft]);
  const field = useRef<HTMLTextAreaElement>(null);
  const grow = useRef<HTMLDivElement>(null);

  const change = (next: string) => {
    touched.current = true;
    setText(next);
  };
  // Told once the field has been drawn with the new text, so that its height is the new one.
  const told = useRef(onChange);
  useEffect(() => {
    told.current = onChange;
  });
  useEffect(() => {
    if (touched.current) told.current?.(text, grow.current?.getBoundingClientRect().height ?? 0);
  }, [text]);

  const stampIt = () => {
    if (!text.trim() && !wordless) return;
    onStamp(text.trim());
    change("");
    field.current?.focus();
  };

  return (
    <form
      className="composer"
      onSubmit={(event) => {
        event.preventDefault();
        stampIt();
      }}
    >
      {/* The field is always named the same; what is shown above it may be what is being answered. */}
      <label htmlFor="thought" className={hint ? "visually-hidden" : "hint"}>
        what&rsquo;s on your mind
      </label>
      {hint && <div className="hint answering-hint">{hint}</div>}
      {/* The field grows with what is written: an unseen copy of the text gives it its height. */}
      <div className="grow" ref={grow} data-text={text}>
        <textarea
          id="thought"
          ref={field}
          // The cursor is the reason the app opens: it is in the first paint.
          autoFocus
          rows={3}
          value={text}
          onChange={(event) => change(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) stampIt();
          }}
        />
      </div>
      <div className="composer-tools">
        {/* One row, whatever arrives in it later (the place, once the device knows it): it
            scrolls sideways rather than grow a second row and move the page. */}
        <div className="composer-chips">{tools}</div>
        <button type="submit" className="stamp-button">
          Stamp
        </button>
      </div>
    </form>
  );
}

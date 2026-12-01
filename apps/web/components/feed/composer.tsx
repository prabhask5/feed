"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Doodle } from "@/components/paper/ink";

/** The blank space at the top of today's page, with the cursor already in it. */
export function Composer({
  draft = "",
  onStamp,
}: {
  draft?: string;
  onStamp: (text: string) => void;
}) {
  const [text, setText] = useState("");
  // A draft is restored after the page is on screen: the shell the server sends holds no thought.
  useEffect(() => setText(draft), [draft]);
  const field = useRef<HTMLTextAreaElement>(null);

  const stampIt = () => {
    if (!text.trim()) return;
    onStamp(text.trim());
    setText("");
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
      <label htmlFor="thought" className="hint">
        what&rsquo;s on your mind
      </label>
      {/* The field grows with what is written: an unseen copy of the text gives it its height. */}
      <div className="grow" data-text={text}>
        <textarea
          id="thought"
          ref={field}
          // The cursor is the reason the app opens: it is in the first paint.
          autoFocus
          rows={3}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) stampIt();
          }}
        />
      </div>
      <div className="composer-tools">
        <span className="chip">
          <Doodle name="map-pin" seed={3} tool="ink" size={18} />
          Ichijoji, Kyoto
        </span>
        <span className="chip">
          <Doodle name="hourglass" seed={4} tool="ink" size={18} />
          now
        </span>
        <Link className="chip" href="/design/sketch" aria-label="Sketch instead" prefetch={false}>
          <Doodle name="pencil" seed={5} tool="ink" size={18} />
          sketch
        </Link>
        <button type="submit" className="stamp-button">
          Stamp
        </button>
      </div>
    </form>
  );
}

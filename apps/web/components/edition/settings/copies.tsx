"use client";

// Something to take along: a line with a key that copies it.
import { useRef } from "react";
import { stamp } from "@feed/press";
import { Sign } from "../signs";

export function Copies({ name, children }: { name: string; children: string }) {
  const key = useRef<HTMLButtonElement>(null);
  return (
    <div className="copies">
      <b>{name}</b>
      <div>
        <code>{children}</code>
        <button
          type="button"
          ref={key}
          aria-label={`Copy: ${name}`}
          onClick={() =>
            void navigator.clipboard?.writeText(children).then(
              () => {
                const at = key.current;
                if (!at) return;
                at.dataset.done = "";
                void stamp(at.firstElementChild as Element, at);
                setTimeout(() => delete at.dataset.done, 1600);
              },
              () => undefined,
            )
          }
        >
          <Sign name="copy" />
          <Sign name="done" />
        </button>
      </div>
    </div>
  );
}

"use client";

// The blank page (spec 23): the first thing there is, whatever Feed is opened for. It is in the
// page as sent, so that it can be written on before any of the app has started.
import { type KeyboardEvent, type Ref } from "react";
import { longDate, weekday } from "@feed/shared/edition/words";
import { Icon, Key, Rule } from "./parts";

/**
 * Runs as the page is read, before it is painted: the server cannot know what day it is where
 * the owner is, so the paper of the day and its date are put on here.
 */
export const TODAY_SCRIPT = `(function(){try{var d=new Date(),v=document.querySelector(".write-sheet"),D=["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"],M=["January","February","March","April","May","June","July","August","September","October","November","December"];v.className=v.className.replace(/paper-\\d/,"paper-"+d.getDay());[document.body,document.querySelector(".stage")].forEach(function(e){e.className=e.className.replace(/paper-\\d/,"paper-"+d.getDay())});v.querySelector("[data-today]").textContent=D[d.getDay()]+", "+d.getDate()+" "+M[d.getMonth()]}catch(e){}})()`;

export function WriteSheet({
  today,
  words,
  count,
  line,
  rule,
  onChange,
  onPrint,
  onPaper,
  beside,
  busy,
  children,
}: {
  /** The owner's date. Unknown to the server, and until the page has started. */
  today?: string;
  words: Ref<HTMLTextAreaElement>;
  /** Written by the press: today's count, and the quiet line under the page. */
  count: Ref<HTMLSpanElement>;
  line: Ref<HTMLParagraphElement>;
  rule: Ref<HTMLDivElement>;
  onChange: () => void;
  onPrint: () => void;
  onPaper: () => void;
  /** The paper lies beside the page: there is nothing to go to. */
  beside?: boolean;
  busy?: boolean;
  children?: React.ReactNode;
}) {
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      onPrint();
    }
  };
  return (
    <section
      className={`view write-sheet paper-${today ? weekday(today) : 3}`}
      data-view="write"
      data-always
      aria-label="Write"
      suppressHydrationWarning
      // One tap anywhere on the page is a tap on the words.
      onClick={(event) => {
        if (event.target instanceof Element && !event.target.closest("button,a,textarea"))
          event.currentTarget.querySelector("textarea")?.focus();
      }}
    >
      <div className="top">
        <h1 data-today suppressHydrationWarning>
          {today ? longDate(today) : ""}
        </h1>
        <button
          type="button"
          className="text-key"
          // Beside the paper it only says how many there are.
          disabled={beside}
          onClick={onPaper}
        >
          <Icon name="paper" data-paper-icon />
          <span>
            Paper<span className="comma">, </span>
            <span className="wheel" ref={count} />
          </span>
        </button>
      </div>
      <Rule ref={rule} />
      <div className="blank">
        <textarea
          ref={words}
          aria-label="Your thought"
          placeholder="What’s the news?"
          autoComplete="off"
          autoFocus
          enterKeyHint="enter"
          onChange={onChange}
          onKeyDown={onKey}
        />
      </div>
      <p className="quiet-line" ref={line} role="status" />
      <Key main disabled={busy} onClick={onPrint} data-print>
        Print it
      </Key>
      {children}
    </section>
  );
}

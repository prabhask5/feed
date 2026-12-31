"use client";

// Everything out as one zip, and files in as thoughts (spec 15). Both are done in a worker; this
// is what the owner sees of them.
import { useEffect, useRef, useState } from "react";
import { kick, storeName } from "@/lib/client/journal";
import { settle } from "@/lib/edition/settle";
import { Key } from "../parts";
import { Choice } from "../rows";
import type { ArchiveAnswer, ArchiveAsk, Preview } from "@/workers/archive.worker";

const FORMATS: Record<Preview["format"], string> = {
  feed: "an export of Feed",
  markdown: "Markdown or plain text",
  csv: "CSV",
  dayone: "Day One",
  notes: "notes, one thought each",
};
const COLUMNS = [
  ["date", "the date"],
  ["text", "the text"],
  ["place", "the place"],
  ["lat", "latitude"],
  ["lng", "longitude"],
] as const;
/** A day as it is written, wherever this is. */
const day = (date: string | null | undefined) =>
  date
    ? new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      })
    : "";
const count = (n: number, one: string) => `${n.toLocaleString("en")} ${one}${n === 1 ? "" : "s"}`;

export function Archive() {
  const worker = useRef<Worker | undefined>(undefined);
  const [busy, setBusy] = useState<"export" | "read" | "bring">();
  const [progress, setProgress] = useState<{ done: number; total: number }>();
  const [said, setSaid] = useState("");
  /** Which of the two was asked for last: what is said is said under its key. */
  const [about, setAbout] = useState<"out" | "in">("out");
  const [preview, setPreview] = useState<Preview>();
  const [link, setLink] = useState<{ href: string; name: string }>();
  const files = useRef<File[]>([]);
  const [notes, setNotes] = useState(false);

  useEffect(
    () => () => {
      worker.current?.terminate();
    },
    [],
  );
  useEffect(() => () => void (link && URL.revokeObjectURL(link.href)), [link]);

  const ask = (message: ArchiveAsk) => {
    if (!worker.current) {
      worker.current = new Worker("/demo/workers/archive.js", { name: storeName() });
      worker.current.addEventListener("message", (event: MessageEvent<ArchiveAnswer>) => {
        const answer = event.data;
        if (answer.type === "progress")
          return setProgress({ done: answer.done, total: answer.total });
        setBusy(undefined);
        setProgress(undefined);
        if (answer.type === "exported") {
          const name = `feed-${new Date().toISOString().slice(0, 10)}.zip`;
          setLink({ href: URL.createObjectURL(answer.file), name });
          setSaid(
            // Drawings are from an earlier Feed: most journals have none, and hear nothing of them.
            `${count(answer.thoughts, "thought")}${answer.sketches > 0 ? ` and ${count(answer.sketches, "old drawing")}` : ""} ${answer.thoughts === 1 && answer.sketches === 0 ? "is" : "are"} in the file.` +
              (answer.missing > 0
                ? ` ${count(answer.missing, "drawing")} could not be fetched.`
                : ""),
          );
        } else if (answer.type === "preview") {
          settle("page", () => {
            setPreview(answer.preview);
            setSaid("");
          });
        } else if (answer.type === "brought") {
          files.current = [];
          settle("page", () => {
            setPreview(undefined);
            const { added, already } = answer;
            const here = `${already.toLocaleString("en")} ${already === 1 ? "was" : "were"} here already.`;
            setSaid(
              !added && already
                ? `Nothing new: ${here}`
                : `${count(added, "thought")} brought in${already ? `; ${here}` : "."}`,
            );
          });
          kick();
        } else setSaid(answer.message);
      });
    }
    setBusy(message.type);
    setAbout(message.type === "export" ? "out" : "in");
    worker.current.postMessage(message);
  };
  const tz = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
  const reread = (changes: { columns?: Preview["columns"]; notes?: boolean }) =>
    ask({ type: "read", files: files.current, tz: tz(), notes, ...changes });

  /** Room is kept for what is said, so that nothing below it moves. */
  const note = (of: "out" | "in") => (
    <p className="note two-lines" role="status">
      {of !== about
        ? ""
        : busy
          ? progress
            ? `${busy === "export" ? "Writing" : "Bringing in"} ${progress.done.toLocaleString("en")} of ${progress.total.toLocaleString("en")}`
            : busy === "read"
              ? "Reading it"
              : "Working on it"
          : said}
    </p>
  );

  return (
    <>
      <p className="say">
        One zip of plain files that read without Feed: every thought, with its place and its
        versions.
      </p>
      {/* The file takes the place of the key that made it, however long that took. */}
      {link && !busy ? (
        <a className="key main" href={link.href} download={link.name}>
          Save {link.name}
        </a>
      ) : (
        <Key
          disabled={busy !== undefined}
          data-waits={busy === "export" ? "" : undefined}
          onClick={() => ask({ type: "export" })}
        >
          Export everything
        </Key>
      )}
      {note("out")}
      <h3>Bring in</h3>
      <p className="say">
        An export of Feed, Markdown, plain text, CSV or Day One. You see what is in it first, and
        the same file twice adds nothing.
      </p>
      <label className="key file-key" data-waits={busy === "read" ? "" : undefined}>
        Choose a file
        <input
          type="file"
          multiple
          accept=".zip,.jsonl,.json,.csv,.md,.markdown,.txt"
          aria-label="A file to bring in"
          disabled={busy !== undefined}
          onChange={(event) => {
            files.current = [...(event.target.files ?? [])];
            event.target.value = "";
            setLink(undefined);
            if (files.current.length > 0) reread({});
          }}
        />
      </label>
      {note("in")}
      {preview && (
        <div role="group" aria-label="What would be brought in">
          <p className="say">
            {preview.count === 0
              ? "Nothing in it can be brought in."
              : `${count(preview.count, "thought")}, ${preview.from === preview.to ? `on ${day(preview.from)}` : `from ${day(preview.from)} to ${day(preview.to)}`}, read as ${FORMATS[preview.format]}.`}
          </p>
          {preview.sample.length > 0 && (
            <ul className="list">
              {preview.sample.map((line, i) => (
                <li key={i} className="story-text">
                  {line}
                </li>
              ))}
            </ul>
          )}
          {preview.header &&
            COLUMNS.map(([key, label]) => (
              <label key={key} className="row">
                <span>Which column is {label}?</span>
                <Choice
                  value={preview.columns?.[key] ?? -1}
                  disabled={busy !== undefined}
                  onChange={(event) => {
                    const at = Number(event.target.value);
                    reread({
                      columns: {
                        date: 0,
                        text: 1,
                        ...preview.columns,
                        [key]: at < 0 ? undefined : at,
                      },
                    });
                  }}
                >
                  {key !== "date" && key !== "text" && <option value={-1}>None</option>}
                  {preview.header?.map((cell, i) => (
                    <option key={i} value={i}>
                      {cell || `Column ${i + 1}`}
                    </option>
                  ))}
                </Choice>
              </label>
            ))}
          {preview.notable && preview.count > 0 && (
            <label className="row">
              <span>
                One thought in each file
                <small>For a folder of notes</small>
              </span>
              <input
                type="checkbox"
                role="switch"
                className="switch"
                aria-label="One thought in each file"
                checked={notes}
                disabled={busy !== undefined}
                onChange={(event) => {
                  setNotes(event.target.checked);
                  reread({ notes: event.target.checked });
                }}
              />
            </label>
          )}
          {preview.problems.length > 0 && (
            // (Where nothing else is said of the file, why is said at once.)
            <details className="more" open={preview.count === 0 || undefined}>
              <summary>{count(preview.problems.length, "thing")} could not be read</summary>
              <ul className="list">
                {preview.problems.map((problem, i) => (
                  <li key={i}>{problem}</li>
                ))}
              </ul>
            </details>
          )}
          <div className="two-keys">
            {preview.count > 0 && (
              <Key
                main
                disabled={busy !== undefined}
                data-waits={busy === "bring" ? "" : undefined}
                onClick={() => ask({ type: "bring" })}
              >
                Bring them in
              </Key>
            )}
            <Key
              disabled={busy !== undefined}
              onClick={() => {
                files.current = [];
                settle("page", () => setPreview(undefined));
              }}
            >
              Leave it
            </Key>
          </div>
        </div>
      )}
    </>
  );
}

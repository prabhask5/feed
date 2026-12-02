"use client";

// The journal out as one zip, and files in as thoughts (spec 15), in Settings. Both are done
// in a worker; this is what the owner sees of them.
import { useEffect, useRef, useState } from "react";
import { kick } from "@/lib/client/journal";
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
const count = (n: number, one: string) => `${n.toLocaleString("en")} ${one}${n === 1 ? "" : "s"}`;

export function Archive() {
  const worker = useRef<Worker | undefined>(undefined);
  const [busy, setBusy] = useState<"export" | "read" | "bring">();
  const [progress, setProgress] = useState<{ done: number; total: number }>();
  const [said, setSaid] = useState("");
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
      worker.current = new Worker("/workers/archive.js");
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
            `${count(answer.thoughts, "thought")} and ${count(answer.sketches, "sketch").replace("sketchs", "sketches")} are in the file.` +
              (answer.missing > 0
                ? ` ${count(answer.missing, "sketch").replace("sketchs", "sketches")} could not be fetched.`
                : ""),
          );
        } else if (answer.type === "preview") {
          setPreview(answer.preview);
          setSaid("");
        } else if (answer.type === "brought") {
          setPreview(undefined);
          files.current = [];
          setSaid(
            `${count(answer.added, "thought")} brought in; ${answer.already.toLocaleString("en")} were here already.`,
          );
          kick();
        } else setSaid(answer.message);
      });
    }
    setBusy(message.type);
    worker.current.postMessage(message);
  };
  const tz = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
  const reread = (changes: { columns?: Preview["columns"]; notes?: boolean }) =>
    ask({ type: "read", files: files.current, tz: tz(), notes, ...changes });

  return (
    <>
      <h3>Your archive</h3>
      <div className="setting">
        <button
          type="button"
          className="chip"
          disabled={busy !== undefined}
          onClick={() => ask({ type: "export" })}
        >
          export everything
        </button>
        <label className="chip file-chip">
          bring in a file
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
      </div>
      {/* Room is kept for what is said, so that nothing below it moves. */}
      <p className="quiet said-line archive-said" role="status">
        {busy
          ? progress
            ? `${busy === "export" ? "Writing" : "Bringing in"} ${progress.done.toLocaleString("en")} of ${progress.total.toLocaleString("en")}…`
            : busy === "read"
              ? "Reading…"
              : "Working…"
          : said}
        {link && !busy && (
          <>
            {" "}
            <a href={link.href} download={link.name}>
              save {link.name}
            </a>
          </>
        )}
      </p>
      {preview && (
        <div className="import-preview" role="group" aria-label="What would be brought in">
          <p>
            {preview.count === 0
              ? "Nothing in it can be brought in."
              : `${count(preview.count, "thought")}, ${preview.from === preview.to ? `on ${preview.from}` : `from ${preview.from} to ${preview.to}`}, read as ${FORMATS[preview.format]}.`}
          </p>
          {preview.sample.length > 0 && (
            <ul>
              {preview.sample.map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ul>
          )}
          {preview.header && (
            <div className="columns">
              {COLUMNS.map(([key, label]) => (
                <label key={key}>
                  {label}
                  <select
                    value={preview.columns?.[key] ?? -1}
                    disabled={busy !== undefined}
                    onChange={(event) => {
                      const at = Number(event.target.value);
                      const next = {
                        date: 0,
                        text: 1,
                        ...preview.columns,
                        [key]: at < 0 ? undefined : at,
                      };
                      reread({ columns: next });
                    }}
                  >
                    {key !== "date" && key !== "text" && <option value={-1}>none</option>}
                    {preview.header?.map((cell, i) => (
                      <option key={i} value={i}>
                        {cell || `column ${i + 1}`}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          )}
          {preview.notable && (
            <label className="notes-way">
              <input
                type="checkbox"
                checked={notes}
                disabled={busy !== undefined}
                onChange={(event) => {
                  setNotes(event.target.checked);
                  reread({ notes: event.target.checked });
                }}
              />{" "}
              each file is one thought (notes)
            </label>
          )}
          {preview.problems.length > 0 && (
            <details>
              <summary>{count(preview.problems.length, "thing")} could not be read</summary>
              <ul>
                {preview.problems.map((problem, i) => (
                  <li key={i}>{problem}</li>
                ))}
              </ul>
            </details>
          )}
          <p className="sheet-keys">
            <button
              type="button"
              className="chip"
              disabled={busy !== undefined || preview.count === 0}
              onClick={() => ask({ type: "bring" })}
            >
              bring them in
            </button>
            <button
              type="button"
              className="chip"
              disabled={busy !== undefined}
              onClick={() => {
                setPreview(undefined);
                files.current = [];
              }}
            >
              leave it
            </button>
          </p>
        </div>
      )}
      <p className="quiet">
        The export is one zip of plain files that read without Feed. Bringing the same file in twice
        adds nothing.
      </p>
    </>
  );
}

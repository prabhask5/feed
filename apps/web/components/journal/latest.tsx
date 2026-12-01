"use client";

// The newest thoughts on this device, as the feed draws a thought.
import type { ThoughtRow } from "@feed/local";
import type { Thought } from "@feed/shared";
import { ThoughtEntry } from "@/components/feed/thought";

const convert = (row: ThoughtRow): Thought => ({
  id: row.id,
  body: row.body,
  writtenAt: Date.parse(row.written_at),
  tz: row.tz,
  localDate: row.local_date,
  lat: row.lat,
  lng: row.lng,
  place: null,
  sketchId: row.sketch_id,
  replyTo: row.reply_to,
  pinned: row.pinned,
  source: row.source === "shortcut" || row.source === "api" ? row.source : "app",
  revision: row.revision,
});

// A thought that says what it said is the same object as before, so that it is not drawn again:
// every read of the store makes new rows, and most of them are the old ones.
const drawn = new Map<string, { key: string; thought: Thought }>();
function toThought(row: ThoughtRow): Thought {
  const key = `${row.body}|${row.written_at}|${row.tz}|${row.pinned}|${row.sketch_id}|${row.revision}`;
  const before = drawn.get(row.id);
  if (before?.key === key) return before.thought;
  const thought = convert(row);
  drawn.set(row.id, { key, thought });
  if (drawn.size > 500) drawn.delete(drawn.keys().next().value as string);
  return thought;
}

export function Latest({ rows, fresh }: { rows: ThoughtRow[]; fresh?: string }) {
  return (
    <ol className="page latest" aria-label="Latest thoughts">
      {rows.map((row) => (
        <ThoughtEntry
          key={row.id}
          thought={toThought(row)}
          fresh={row.id === fresh}
          answering={
            row.edit_conflict ? "edited on two devices: both versions are kept" : undefined
          }
        />
      ))}
    </ol>
  );
}

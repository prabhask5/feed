// A thought as the device keeps it (the server's row), as the screens draw it.
import type { ThoughtRow } from "@feed/local";
import type { Thought } from "@feed/shared";

export function toThought(row: ThoughtRow): Thought {
  return {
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
    ...(row.edit_conflict ? { editConflict: true } : {}),
  };
}

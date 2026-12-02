// A thought as the device keeps it (the server's row), as the screens draw it.
import type { ThoughtRow } from "@feed/local";
import type { Thought } from "@feed/shared";

/** `names`: the owner's places by id. Left out where the place is not drawn (measuring). */
export function toThought(row: ThoughtRow, names?: ReadonlyMap<string, string>): Thought {
  return {
    id: row.id,
    body: row.body,
    writtenAt: Date.parse(row.written_at),
    tz: row.tz,
    localDate: row.local_date,
    lat: row.lat,
    lng: row.lng,
    place: (row.place_id && names?.get(row.place_id)) || null,
    sketchId: row.sketch_id,
    replyTo: row.reply_to,
    pinned: row.pinned,
    source: row.source === "shortcut" || row.source === "api" ? row.source : "app",
    revision: row.revision,
    ...(row.edit_conflict ? { editConflict: true } : {}),
  };
}

// A thought as the device keeps it (the server's row), as the screens draw it.
import type { ThoughtRow } from "@feed/local";
import type { Thought } from "@feed/shared";
import { readWeather } from "@feed/shared/weather";

/** `names`: the owner's places by id. Left out where the place is not drawn (measuring). */
export function toThought(row: ThoughtRow, names?: ReadonlyMap<string, string>): Thought {
  const weather = readWeather(row.weather);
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
    ...(row.prompt_id ? { promptId: row.prompt_id } : {}),
    pinned: row.pinned,
    source: row.source === "shortcut" || row.source === "api" ? row.source : "app",
    revision: row.revision,
    ...(weather ? { weather } : {}),
    ...(row.edit_conflict ? { editConflict: true } : {}),
  };
}

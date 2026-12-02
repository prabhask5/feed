// A thought as search needs it (spec 11), from a thought as the screens draw it.
import { afterDark } from "../sky.ts";
import { tagsOf } from "../tags.ts";
import type { Thought } from "../thought.ts";
import { localHour } from "../time.ts";
import { fold } from "./fold.ts";
import type { SearchDoc } from "./match.ts";

export function searchDoc(thought: Thought): SearchDoc {
  return {
    id: thought.id,
    body: thought.body,
    place: thought.place,
    tags: tagsOf(thought.body).map(fold),
    localDate: thought.localDate,
    hour: localHour(thought.writtenAt, thought.tz),
    writtenAt: thought.writtenAt,
    sketch: thought.sketchId !== null,
    reply: thought.replyTo !== null,
    pinned: thought.pinned,
    weather: thought.weather?.kind ?? null,
    night:
      thought.afterDark ??
      (thought.lat !== null &&
        thought.lng !== null &&
        afterDark(thought.writtenAt, thought.localDate, thought.lat, thought.lng)),
  };
}

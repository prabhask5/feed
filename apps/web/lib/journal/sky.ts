// The sky over a thought of the journal (spec 10): whether it was written after dark, where
// it was written. Worked out when the thought is about to be drawn, on the device.
import type { Thought } from "@feed/shared";
import { afterDark } from "@feed/shared/sky";

export function underSky(thought: Thought): Thought {
  if (thought.lat === null || thought.lng === null || thought.afterDark !== undefined)
    return thought;
  return {
    ...thought,
    afterDark: afterDark(thought.writtenAt, thought.localDate, thought.lat, thought.lng),
  };
}

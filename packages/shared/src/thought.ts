import type { WeatherKind } from "./weather.ts";

/** Where a thought was written from. */
export type ThoughtSource = "app" | "shortcut" | "api";

/** One entry of the journal: text, stamped with the moment and the place it was written. */
export interface Thought {
  /** UUIDv7, made on the device. */
  id: string;
  body: string;
  /** The moment the thought was stamped, in epoch milliseconds. */
  writtenAt: number;
  /** IANA time zone of the device when stamped. Days and hours are grouped by it. */
  tz: string;
  /** The page the thought belongs to: its calendar date in `tz`, as YYYY-MM-DD. */
  localDate: string;
  lat: number | null;
  lng: number | null;
  place: string | null;
  /** The sketch drawn with the thought. */
  sketchId: string | null;
  /** The earlier thought this one answers. */
  replyTo: string | null;
  /** The card of the prompt deck it was written under, before The Edition (spec 04). */
  promptId?: string | null;
  pinned: boolean;
  source: ThoughtSource;
  /** Starts at 1 and grows by one with every edit. */
  revision: number;
  /** The weather where and when it was written, once the server has filled it in (spec 10). */
  weather?: { kind: WeatherKind; temp_c: number | null };
  /** Written before sunrise or after sunset where it was written, when that is known. */
  afterDark?: boolean;
  /** Edited on two devices that had not heard of each other; both versions are kept. */
  editConflict?: boolean;
}

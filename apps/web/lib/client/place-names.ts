// The names of the owner's places, by id, for the stamps (spec 10). A thought's row says
// which place; the name is the place's, so that a rename is on every thought at once.
import { journal } from "./journal";

const names = new Map<string, string>();
let reading: Promise<void> | undefined;

async function read(): Promise<void> {
  const store = await journal();
  for (const place of await store.places()) names.set(place.id, place.name);
}

/** The names as they are on the device now. Resolves when they have been read. */
export function placeNames(): Promise<ReadonlyMap<string, string>> {
  if (!reading) {
    reading = read();
    // Read again whenever the journal changes: a place may have been made, renamed or pulled.
    void journal().then((store) => store.onChange(() => (reading = read())));
  }
  return reading.then(() => names);
}

/** The names without waiting: what has been read so far. */
export const knownPlaceNames = (): ReadonlyMap<string, string> => names;

/** A place made on this page a moment ago, before the next reading. */
export function notePlace(id: string, name: string): void {
  if (!names.has(id)) names.set(id, name);
}

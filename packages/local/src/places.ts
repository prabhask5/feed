// The owner's places near a spot, and a thought moved to another place by hand (spec 10).
// Apart from the store, so that the page that only writes a thought does not carry them.
import { distanceKm } from "@feed/shared/geo";
import { round5, SAME_PLACE_M, type Store } from "./store.ts";
import type { PlaceRow, ThoughtRow } from "./types.ts";

/** The owner's places within this many metres are offered on the composer's chip. */
export const NEARBY_M = 1000;

/** The owner's places near a spot that still say where they are, the nearest first. */
export async function placesNear(
  store: Store,
  lat: number,
  lng: number,
  metres = NEARBY_M,
): Promise<PlaceRow[]> {
  return (await store.places())
    .flatMap((place) => {
      if (place.lat === null || place.lng === null) return [];
      const away = distanceKm(lat, lng, place.lat, place.lng) * 1000;
      return away <= metres ? [{ place, away }] : [];
    })
    .sort((a, b) => a.away - b.away)
    .map(({ place }) => place);
}

/**
 * The places the composer's chip offers beside where the device is: the owner's places
 * nearby, but for the one a thought stamped here goes to anyway; four at most.
 */
export async function otherPlacesNear(store: Store, lat: number, lng: number): Promise<PlaceRow[]> {
  const near = await placesNear(store, lat, lng);
  const first = near[0];
  const taken =
    first !== undefined &&
    distanceKm(lat, lng, first.lat as number, first.lng as number) * 1000 <= SAME_PLACE_M;
  return near.slice(taken ? 1 : 0, taken ? 5 : 4);
}

/**
 * Moves a thought to another of the owner's places, by hand. It takes the place and the
 * place's own position. For a thought that had a place it is an edit, and the version
 * before is kept; a thought that had none is simply given one, as a late fix is.
 */
export async function placeThought(store: Store, id: string, placeId: string): Promise<ThoughtRow> {
  const place = (await store.places()).find((each) => each.id === placeId);
  if (!place) throw new Error("There is no such place on this device.");
  const before = await store.get(id);
  if (before?.place_id === placeId) return before;
  // A thought's coordinates are kept to five places, whatever the place's own are.
  return store.editThought(id, {
    place_id: placeId,
    lat: place.lat === null ? null : round5(place.lat),
    lng: place.lng === null ? null : round5(place.lng),
    accuracy_m: null,
  });
}

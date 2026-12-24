// The owner's places near a spot (spec 10).
// Apart from the store, so that the page that only writes a thought does not carry them.
import { distanceKm } from "@feed/shared/geo";
import type { Store } from "./store.ts";
import type { PlaceRow } from "./types.ts";

/** The owner's places near a spot that still say where they are, the nearest first. */
export async function placesNear(
  store: Store,
  lat: number,
  lng: number,
  metres: number,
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

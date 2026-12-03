// Naming where a thought was written, on the device and with no network (spec 10): the
// nearest populated place from a packed list made from GeoNames' cities500 (CC BY 4.0) by
// `scripts/places.ts`. This file reads that list; nothing here asks anyone anything.
//
// The list, unpacked (little-endian):
//   "FDGEO1", two bytes of padding
//   u32 places, u32 regions, u32 bytes of place names, u32 bytes of region names
//   u32 × 64,801   for each one-degree cell (row by row from 90°S, 180°W), where its places begin
//   u16 × places   how far east in its cell (65,536ths of a degree)
//   u16 × places   how far north in its cell
//   u16 × places   its region
//   u8  × places   its population, as 8 × log2
//   u8  × places   the length of its name in bytes
//   the names, end to end; then the regions, each a length byte and a name

const MAGIC = "FDGEO1";
const CELLS = 360 * 180;
const EARTH_KM = 6371.0088;
const RAD = Math.PI / 180;

/** A place is named by the nearest town within this many kilometres. */
export const NEAR_KM = 25;
/** Beyond that, by the region of the nearest town within this many. */
export const REGION_KM = 250;

export interface Places {
  /** How many places the list holds. */
  count: number;
  /** A name for a spot: "Brooklyn, New York", "somewhere over Nebraska", "at sea". */
  nameAt(lat: number, lng: number): string;
  /** The nearest place within `withinKm`, if any. */
  nearest(
    lat: number,
    lng: number,
    withinKm: number,
  ): { name: string; region: string; km: number; lat: number; lng: number } | undefined;
  /**
   * The towns in a box, the most populous first and `most` at the most: what a map of that
   * box would name (spec 11). `west` may be greater than `east`: the box then crosses 180°.
   */
  within(
    south: number,
    west: number,
    north: number,
    east: number,
    most: number,
  ): { name: string; lat: number; lng: number; size: number }[];
}

export function distanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const a =
    Math.sin(((lat2 - lat1) * RAD) / 2) ** 2 +
    Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(((lng2 - lng1) * RAD) / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Reads the unpacked list. Throws when it is not one. */
export function openPlaces(buffer: ArrayBuffer): Places {
  const bytes = new Uint8Array(buffer);
  const text = new TextDecoder();
  if (text.decode(bytes.subarray(0, 6)) !== MAGIC) throw new Error("Not a list of places.");
  const head = new DataView(buffer, 8, 16);
  const [count, regions, nameBytes] = [0, 4, 8].map((at) => head.getUint32(at, true)) as [
    number,
    number,
    number,
  ];
  let at = 24;
  // Copies, so that each array begins where its numbers can be read from.
  const take = <T>(make: (part: ArrayBuffer) => T, length: number): T => {
    const part = make(buffer.slice(at, at + length));
    at += length;
    return part;
  };
  const cellStart = take((b) => new Uint32Array(b), (CELLS + 1) * 4);
  const east = take((b) => new Uint16Array(b), count * 2);
  const north = take((b) => new Uint16Array(b), count * 2);
  const regionOf = take((b) => new Uint16Array(b), count * 2);
  // Populations, as 8 × log2: for the map (spec 11), which names the largest towns it shows.
  const size = bytes.subarray(at, at + count);
  at += count;
  const nameLength = take((b) => new Uint8Array(b), count);
  const names = bytes.subarray(at, at + nameBytes);
  at += nameBytes;
  const nameStart = new Uint32Array(count + 1);
  for (let i = 0; i < count; i++)
    nameStart[i + 1] = (nameStart[i] as number) + (nameLength[i] as number);
  const regionNames: string[] = [];
  for (let i = 0; i < regions; i++) {
    const length = bytes[at] as number;
    regionNames.push(text.decode(bytes.subarray(at + 1, at + 1 + length)));
    at += 1 + length;
  }

  function nearest(lat: number, lng: number, withinKm: number) {
    // The cells that a circle of that size about the spot can reach. Near a pole a degree
    // of longitude is short, and every cell of the row is looked at.
    const dLat = withinKm / 111.19;
    const [south, north_] = [Math.max(-90, lat - dLat), Math.min(90, lat + dLat)];
    const widest = Math.cos(Math.min(89.99, Math.max(Math.abs(south), Math.abs(north_))) * RAD);
    const dLng = Math.min(180, dLat / widest);
    const rows = [Math.floor(south) + 90, Math.min(179, Math.floor(north_) + 90)] as const;
    let [best, bestKm] = [-1, withinKm];
    let [bestLat, bestLng] = [0, 0];
    for (let row = Math.max(0, rows[0]); row <= rows[1]; row++) {
      const columns = dLng >= 180 ? 360 : Math.floor(lng + dLng) - Math.floor(lng - dLng) + 1;
      for (let k = 0; k < Math.min(360, columns); k++) {
        // Across the antimeridian the columns go round.
        const column = (((Math.floor(lng - dLng) + k + 180) % 360) + 360) % 360;
        const cell = row * 360 + column;
        for (let i = cellStart[cell] as number; i < (cellStart[cell + 1] as number); i++) {
          const [pLat, pLng] = [
            row - 90 + (north[i] as number) / 65536,
            column - 180 + (east[i] as number) / 65536,
          ];
          const km = distanceKm(lat, lng, pLat, pLng);
          if (km <= bestKm) [best, bestKm, bestLat, bestLng] = [i, km, pLat, pLng];
        }
      }
    }
    if (best < 0) return undefined;
    return {
      name: text.decode(names.subarray(nameStart[best], nameStart[best + 1])),
      region: regionNames[regionOf[best] as number] ?? "",
      km: bestKm,
      lat: bestLat,
      lng: bestLng,
    };
  }

  function within(south: number, west: number, north_: number, east_: number, most: number) {
    const found: { i: number; lat: number; lng: number }[] = [];
    const rows = [Math.max(0, Math.floor(south) + 90), Math.min(179, Math.floor(north_) + 90)];
    const span = (((east_ - west) % 360) + 360) % 360 || 360;
    const columns = Math.min(360, Math.floor(west + span) - Math.floor(west) + 1);
    for (let row = rows[0] as number; row <= (rows[1] as number); row++) {
      for (let k = 0; k < columns; k++) {
        const column = (((Math.floor(west) + k + 180) % 360) + 360) % 360;
        const cell = row * 360 + column;
        for (let i = cellStart[cell] as number; i < (cellStart[cell + 1] as number); i++) {
          const lat = row - 90 + (north[i] as number) / 65536;
          const lng = column - 180 + (east[i] as number) / 65536;
          if (lat < south || lat > north_) continue;
          // How far east of the box's west side, going round.
          if ((((lng - west) % 360) + 360) % 360 > span) continue;
          found.push({ i, lat, lng });
        }
      }
    }
    return found
      .sort((a, b) => (size[b.i] as number) - (size[a.i] as number) || a.i - b.i)
      .slice(0, most)
      .map(({ i, lat, lng }) => ({
        name: text.decode(names.subarray(nameStart[i], nameStart[i + 1])),
        lat,
        lng,
        size: size[i] as number,
      }));
  }

  return {
    count,
    nearest,
    within,
    nameAt(lat, lng) {
      const town = nearest(lat, lng, NEAR_KM);
      if (town)
        return town.region && town.region !== town.name
          ? `${town.name}, ${town.region}`
          : town.name;
      const far = nearest(lat, lng, REGION_KM);
      if (far?.region) return `somewhere over ${far.region}`;
      // No town for hundreds of kilometres: the ocean, or the ice.
      return lat < -60 ? "Antarctica" : "at sea";
    },
  };
}

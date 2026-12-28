// Where the device is (spec 10): asked of the browser only when the owner has
// switched place on and has allowed this device to ask, named on the device from the list of
// towns, and sent nowhere but to the owner's own journal.
import type { Where } from "@feed/local";
import { type Fix, FIX_MAX_AGE_MS, FIX_TIMEOUT_MS, freshFix, LateFixes } from "@feed/shared/fix";
import { kept } from "./demo";
import { journal, kick } from "./journal";

/** Set on a device when the owner has allowed it to ask where it is, from a button. */
const ALLOWED = "fd-place-here";
export const allowedHere = () => kept().getItem(ALLOWED) === "1";

type Named = Where & { at: number };
let current: Named | undefined;
const late = new LateFixes();
const listeners = new Set<() => void>();

let worker: Worker | undefined;
let asked = 0;
const naming = new Map<string, (name: string | undefined) => void>();
/** The name of a spot, from the list of towns; nothing when the list cannot be had. */
function nameOf(lat: number, lng: number): Promise<string | undefined> {
  if (!worker) {
    worker = new Worker("/demo/workers/places.js");
    worker.addEventListener("message", (event: MessageEvent<{ id: string; name?: string }>) => {
      naming.get(event.data.id)?.(event.data.name);
      naming.delete(event.data.id);
    });
  }
  const id = String(++asked);
  return new Promise((resolve) => {
    naming.set(id, resolve);
    (worker as Worker).postMessage({ id, lat, lng });
  });
}

async function took(fix: Fix): Promise<void> {
  const name = await nameOf(fix.lat, fix.lng);
  if (!name) return;
  current = { lat: fix.lat, lng: fix.lng, accuracy_m: fix.accuracy_m, name, at: fix.at };
  for (const listener of listeners) listener();
  // The thoughts stamped just before it are completed by it.
  const waiting = late.arrived(Date.now());
  if (waiting.length === 0) return;
  const store = await journal();
  for (const id of waiting) await store.locateThought(id, current);
  kick();
}

const position = (options: PositionOptions) =>
  new Promise<Fix | undefined>((resolve) => {
    if (!("geolocation" in navigator)) return resolve(undefined);
    navigator.geolocation.getCurrentPosition(
      (found) =>
        resolve({
          lat: found.coords.latitude,
          lng: found.coords.longitude,
          accuracy_m: Number.isFinite(found.coords.accuracy) ? found.coords.accuracy : null,
          at: Date.now(),
        }),
      () => resolve(undefined),
      options,
    );
  });

let seeking = false;
/** Asks the device where it is, if place is on and this device may ask. Never prompts. */
async function seek(): Promise<void> {
  if (seeking || !allowedHere()) return;
  // A fix of the last few minutes is not asked for again.
  if (current && Date.now() - current.at < FIX_MAX_AGE_MS / 2) return;
  if (!(await (await journal()).settings()).place) return;
  seeking = true;
  // A quick, rough fix is enough to say which town.
  const fix = await position({
    maximumAge: FIX_MAX_AGE_MS,
    timeout: FIX_TIMEOUT_MS,
    enableHighAccuracy: false,
  });
  seeking = false;
  if (fix) await took(fix);
}

/** Where the next thought will be stamped, when the device knows. */
export const whereNow = (): Named | undefined =>
  freshFix(current, Date.now()) ? current : undefined;

/** Hears of a new fix, and of a new name for a place: it may be the one the device is at. */
function onWhere(listener: () => void): () => void {
  listeners.add(listener);
  const named = journal().then((store) => store.onPlaces(() => current && listener()));
  return () => {
    listeners.delete(listener);
    void named.then((stop) => stop());
  };
}

/** A thought was stamped with no place: a fix within thirty seconds completes it. */
export function stampedWithout(id: string): void {
  late.stamped(id, Date.now());
  void seek();
}

/**
 * The owner switches place on, from a button: the one time the browser may ask for its
 * permission. Answers whether the device may now say where it is.
 */
export async function switchPlaceOn(): Promise<boolean> {
  const fix = await position({ maximumAge: FIX_MAX_AGE_MS, timeout: 20_000 });
  if (!fix) return false;
  kept().setItem(ALLOWED, "1");
  await (await journal()).setSettings({ place: true });
  kick();
  await took(fix);
  return true;
}

export async function switchPlaceOff(): Promise<void> {
  current = undefined;
  await (await journal()).setSettings({ place: false });
  kick();
  for (const listener of listeners) listener();
}

/** What the owner calls where they are: their own place nearby, or the nearest town. */
async function ownName(here: Named): Promise<string> {
  const [store, { placesNear }, { SAME_PLACE_M }] = await Promise.all([
    journal(),
    import("@feed/local/places"),
    import("@feed/local"),
  ]);
  const [near] = await placesNear(store, here.lat, here.lng, SAME_PLACE_M);
  return near?.name ?? here.name;
}

/** Says what the owner calls where they are, now and whenever that changes. */
export async function follow(tell: (name: string | undefined) => void): Promise<void> {
  const read = async () => {
    const here = whereNow();
    tell(here && (await ownName(here)));
  };
  onWhere(() => void read());
  await seek();
  await read();
}

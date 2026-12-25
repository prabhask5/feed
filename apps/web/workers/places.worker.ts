// Names a spot from the list of the world's towns (spec 10), off the main thread and with
// no network beyond fetching the list itself, once, from this server.
/// <reference lib="webworker" />
import { openPlaces, type Places } from "@feed/shared/geo";

let list: Promise<Places> | undefined;
const places = () =>
  (list ??= (async () => {
    const answer = await fetch("/demo/geo/places.bin");
    if (!answer.ok || !answer.body) throw new Error("The list of places could not be fetched.");
    // The file is the list, gzipped.
    const unpacked = answer.body.pipeThrough(new DecompressionStream("gzip"));
    return openPlaces(await new Response(unpacked).arrayBuffer());
  })().catch((error: unknown) => {
    // Asked again, it is fetched again.
    list = undefined;
    throw error;
  }));

self.addEventListener(
  "message",
  ({ data }: MessageEvent<{ id: string; lat: number; lng: number }>) => {
    void places().then(
      (found) => self.postMessage({ id: data.id, name: found.nameAt(data.lat, data.lng) }),
      () => self.postMessage({ id: data.id }),
    );
  },
);

// The demo's journal: an invented one in a store of its own, made afresh each time the demo is
// opened, and from then on the same as a journal of one's own. What is written in it stays in it.
import { Store } from "@feed/local";
import { todayHere } from "@/lib/edition/today";

export async function openDemo(name: string): Promise<Store> {
  await Store.destroy(name);
  // The page listens before anything is put in: the years that come in later are news to it.
  const store = await Store.open({ name });
  const worker = new Worker("/workers/demo.js");
  await new Promise<void>((resolve) => {
    worker.addEventListener("message", () => resolve(), { once: true });
    worker.postMessage({ name, today: todayHere() });
  });
  return store;
}

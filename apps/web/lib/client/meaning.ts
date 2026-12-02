// Thoughts by meaning (spec 14), as a page asks for them. The asking is of the server, which
// has the model; with no network, or meaning off, there is no answer, and the page says so.
import { asOwner } from "./owner";

/** Thought ids, nearest in meaning first; nothing when the server could not be asked or would not answer. */
async function near(answer: Response | undefined): Promise<string[] | undefined> {
  if (!answer?.ok) return undefined;
  return ((await answer.json()) as { near: { id: string }[] }).near.map((each) => each.id);
}

/** The thoughts of other days nearest in meaning to one thought. */
export const echoesOf = (id: string, k = 5): Promise<string[] | undefined> =>
  navigator.onLine
    ? asOwner(`/thoughts/${id}/related?k=${k}`).then(near)
    : Promise.resolve(undefined);

/** The thoughts nearest in meaning to some words. */
export const searchIdeas = (q: string, k = 30): Promise<string[] | undefined> =>
  navigator.onLine
    ? asOwner("/search/meaning", { method: "POST", body: { q, k } }).then(near)
    : Promise.resolve(undefined);

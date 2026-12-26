// The earlier versions of a thought (spec 07). They are on the server; a device fetches them
// when they are looked at and keeps them, since a version never changes.
import type { Revision } from "@feed/local";
import type { Told } from "@/lib/edition/read";
import { journal } from "./journal";

/**
 * A thought's earlier versions, oldest first: what the device has kept, and, when there is a
 * network, what the server has. `complete` is false when the server could not be asked.
 */
async function revisionsOf(id: string): Promise<{ revisions: Revision[]; complete: boolean }> {
  const store = await journal();
  try {
    // With no network the server is not asked: what the device kept is what there is.
    if (!navigator.onLine) throw new Error("offline");
    const session = await fetch("/api/v1/auth/session", { cache: "no-store" });
    if (!session.ok) throw new Error("no session");
    const { access_token, supabase_url, anon_key } = (await session.json()) as {
      access_token: string;
      supabase_url: string;
      anon_key: string;
    };
    const answer = await fetch(
      `${supabase_url}/rest/v1/fd_thought_revisions?thought_id=eq.${encodeURIComponent(id)}&select=thought_id,revision,body,written_at,replaced_at&order=revision`,
      { headers: { apikey: anon_key, Authorization: `Bearer ${access_token}` } },
    );
    if (!answer.ok) throw new Error(`HTTP ${answer.status}`);
    const rows = ((await answer.json()) as Revision[]).map((row) => ({
      ...row,
      written_at: new Date(row.written_at).toISOString(),
      replaced_at: new Date(row.replaced_at).toISOString(),
    }));
    await store.saveRevisions(rows);
    return { revisions: rows, complete: true };
  } catch {
    return { revisions: await store.revisions(id), complete: false };
  }
}

/** Puts them on the story that is on show, if it still is by then. Gives whether there are any. */
export async function lookUp(
  onShow: () => Told | undefined,
  show: (change: { told: Told }) => void,
): Promise<boolean> {
  const id = onShow()?.row.id;
  if (!id) return false;
  const { revisions } = await revisionsOf(id);
  const told = onShow();
  if (told?.row.id === id) show({ told: { ...told, revisions } });
  return revisions.length > 0;
}

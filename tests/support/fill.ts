// Fills a Feed on the local stack with invented thoughts, as an app of the owner's would send them. It
// never touches any other: a journal that is somebody's own is left exactly as it is.
import { randomUUID } from "node:crypto";
import { AWAY, HOMES } from "@feed/shared/seed/places";
import type { Thought } from "@feed/shared/thought";
import { PASSCODE, stack } from "./journal.ts";

const LEFT = "It is left as it is: only a Feed on the local stack (pnpm stack:up) is filled.";

export async function fill(
  address: string,
  thoughts: Pick<Thought, "id" | "body" | "writtenAt" | "tz" | "place" | "pinned" | "source">[],
  say: (text: string) => void = console.info,
): Promise<void> {
  const { url, anonKey, serviceRoleKey, databaseUrl } = stack();
  const base = new URL(address);
  if (!/^(localhost|127\.0\.0\.1|\[::1\])$/.test(base.hostname))
    throw new Error(`That Feed is not on this computer. ${LEFT}`);
  let token = "";
  async function ask<T>(path: string, body?: object): Promise<T> {
    for (;;) {
      const answer = await fetch(new URL(`/api/v1${path}`, base), {
        method: body ? "POST" : "GET",
        headers: {
          "Content-Type": "application/json",
          ...(token && { Authorization: `Bearer ${token}` }),
        },
        body: body && JSON.stringify(body),
      });
      if (answer.ok) return (await answer.json()) as T;
      // Asked too often it waits, but for the passcode: there the wait is for a wrong one.
      if (answer.status !== 429 || path.startsWith("/auth/"))
        throw new Error(`${path}: ${await answer.text()}`);
      const seconds = Number(answer.headers.get("retry-after")) || 1;
      say(`It has been asked a lot, and goes on in ${seconds} s.`);
      await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
    }
  }
  interface Instance {
    configured: boolean;
    supabase_url: string | null;
  }

  if (!(await ask<Instance>("/instance")).configured) {
    // What its environment says of a Supabase counts for more than what is sent to it, and is not told
    // before it is set up: that could be anybody's.
    const { from_env } = await ask<{ from_env: Record<string, boolean> }>("/setup/state");
    if (Object.values(from_env).some(Boolean))
      throw new Error(`Its environment says which Supabase it is on. ${LEFT}`);
    const connected = await ask<{ ok: boolean }>("/setup/connect", {
      supabase_url: url,
      anon_key: anonKey,
      service_role_key: serviceRoleKey,
      database_url: databaseUrl,
    });
    if (!connected.ok) throw new Error("The local stack does not answer: pnpm stack:up");
    await ask("/setup/migrate", {});
    await ask("/setup/passcode", { passcode: PASSCODE, confirm: PASSCODE });
  }
  if ((await ask<Instance>("/instance")).supabase_url !== url)
    throw new Error(`That Feed is on another Supabase. ${LEFT}`);

  const session = await ask<{ access_token: string }>("/auth/passcode", {
    passcode: PASSCODE,
    device: { name: "The invented archive", kind: "client" },
  });
  token = session.access_token;
  const spots = [...HOMES, ...AWAY].flatMap((city) => city.spots);
  const places = new Map(
    spots.map((spot, i) => [
      spot.name,
      { ...spot, id: `00000000-0000-7000-8000-${String(i + 1).padStart(12, "0")}` },
    ]),
  );
  const ops = [
    ...[...places.values()].map(({ id, name, lat, lng }) => ({
      kind: "place.create",
      place: { id, name, lat, lng, source: "device" },
    })),
    ...thoughts.map((each) => {
      const place = each.place ? places.get(each.place) : undefined;
      return {
        kind: "thought.create",
        thought: {
          id: each.id,
          body: each.body || "A page with nothing on it but the time.",
          written_at: new Date(each.writtenAt).toISOString(),
          tz: each.tz,
          pinned: each.pinned,
          source: each.source,
          ...(place && { place_id: place.id, lat: place.lat, lng: place.lng }),
        },
      };
    }),
  ].map((op) => ({ op_id: randomUUID(), ...op }));
  let refused = 0;
  for (let i = 0; i < ops.length; i += 100) {
    const { results } = await ask<{ results: { status: string }[] }>("/sync/push", {
      ops: ops.slice(i, i + 100),
    });
    refused += results.filter((each) => each.status === "refused").length;
  }
  await ask("/auth/signout", {});
  say(`They are in ${base.origin}, ${refused} refused. The passcode is ${PASSCODE}.`);
}

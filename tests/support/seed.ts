// Generates an invented archive and prints what is in it: `pnpm dev:seed`.
//
//   pnpm dev:seed                              the demo archive, ending today
//   pnpm dev:seed --archive small              the small archive the e2e tests use
//   pnpm dev:seed --years 40 --per-day 6       any size
//   pnpm dev:seed --end 2030-01-01 --out a.json   a fixed last day, written as JSON
//   pnpm dev:seed --into http://localhost:3000    into the Feed that runs there, on the local stack:
//                                                 sets it up, with the passcode 314159, and fills it
//
// The same words give the same thoughts, each time; filled in twice, they are there once.
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { archive, generateArchive, type ArchiveName } from "@feed/shared/seed";
import { AWAY, HOMES } from "@feed/shared/seed/places";
import { PASSCODE, stack } from "./journal.ts";

const { values } = parseArgs({
  options: {
    archive: { type: "string", default: "demo" },
    end: { type: "string", default: new Date().toISOString().slice(0, 10) },
    years: { type: "string" },
    "per-day": { type: "string" },
    seed: { type: "string" },
    out: { type: "string" },
    into: { type: "string" },
  },
});

if (values.archive !== "small" && values.archive !== "demo") {
  throw new Error(`Unknown archive "${values.archive}". Use small or demo.`);
}
const preset = archive(values.archive satisfies ArchiveName, values.end);
const spec = {
  ...preset,
  years: values.years ? Number(values.years) : preset.years,
  perDay: values["per-day"] ? Number(values["per-day"]) : preset.perDay,
  seed: values.seed ? Number(values.seed) : preset.seed,
};

const thoughts = generateArchive(spec);
const zones = new Set(thoughts.map((t) => t.tz));
const places = new Set(thoughts.map((t) => t.place).filter(Boolean));
console.info(
  [
    `${thoughts.length} thoughts over ${spec.years} years, ending ${spec.end} (seed ${spec.seed})`,
    `${new Set(thoughts.map((t) => t.localDate)).size} days with a thought`,
    `${zones.size} time zones, ${places.size} places`,
    `${thoughts.filter((t) => t.replyTo).length} replies, ${thoughts.filter((t) => t.pinned).length} pinned`,
  ].join("\n"),
);
if (values.out) {
  writeFileSync(values.out, JSON.stringify(thoughts));
  console.info(`Written to ${values.out}.`);
}
if (values.into) await fill(values.into);

/** Everything goes in as an app of the owner's would send it. */
async function fill(address: string): Promise<void> {
  const { url, anonKey, serviceRoleKey, databaseUrl } = stack();
  let token = "";
  async function ask<T>(path: string, body?: object): Promise<T> {
    for (;;) {
      const answer = await fetch(`${address.replace(/\/$/, "")}/api/v1${path}`, {
        method: body ? "POST" : "GET",
        headers: {
          "Content-Type": "application/json",
          ...(token && { Authorization: `Bearer ${token}` }),
        },
        body: body && JSON.stringify(body),
      });
      if (answer.ok) return (await answer.json()) as T;
      if (answer.status !== 429) throw new Error(`${path}: ${await answer.text()}`);
      const seconds = Number(answer.headers.get("retry-after")) || 1;
      await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
    }
  }
  interface Instance {
    configured: boolean;
    supabase_url: string | null;
  }
  const before = await ask<Instance>("/instance");
  // Somebody's own journal is never filled with invented thoughts.
  if (before.supabase_url && before.supabase_url !== url)
    throw new Error("That Feed is not on the local stack (pnpm stack:up), and is left as it is.");
  if (!before.configured) {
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
  const session = await ask<{ access_token: string }>("/auth/passcode", {
    passcode: PASSCODE,
    device: { name: "The invented archive", kind: "client" },
  });
  token = session.access_token;

  const spots = [...HOMES, ...AWAY].flatMap((city) => city.spots);
  const idOf = new Map(
    spots.map((spot, i) => [
      spot.name,
      `00000000-0000-7000-8000-${String(i + 1).padStart(12, "0")}`,
    ]),
  );
  const ops = [
    ...spots.map(({ name, lat, lng }) => ({
      kind: "place.create",
      place: { id: idOf.get(name), name, lat, lng, source: "device" },
    })),
    ...thoughts.map((each) => ({
      kind: "thought.create",
      thought: {
        id: each.id,
        body: each.body || "A page with nothing on it but the time.",
        written_at: new Date(each.writtenAt).toISOString(),
        tz: each.tz,
        place_id: (each.place && idOf.get(each.place)) || null,
      },
    })),
  ].map((op) => ({ op_id: randomUUID(), ...op }));
  let refused = 0;
  for (let i = 0; i < ops.length; i += 100) {
    const { results } = await ask<{ results: { status: string }[] }>("/sync/push", {
      ops: ops.slice(i, i + 100),
    });
    refused += results.filter((each) => each.status === "refused").length;
  }
  await ask("/auth/signout", {});
  console.info(`They are in ${address}, ${refused} refused. The passcode is ${PASSCODE}.`);
}

import { readFileSync, writeFileSync } from "node:fs";
import { wallTime } from "@feed/shared/time";
import { getConfig } from "./config";
import { layout, mapDb, meaningDb, modelAtRest } from "./meaning";
import { mapThoughts, MEANING_DEFAULTS, readThoughts } from "./meaning/job";
import { fillWeather, type Net, type RefineDb, refinePlaces, type WeatherDb } from "./outside";
import { dataPath } from "./paths";
import { nudge, type NudgeDb, type NudgeState, pushContact, vapidKeys } from "./push";
import { appSecret } from "./secret";
import { adminClient, type Db } from "./supabase";

/** How often the server's jobs run. Each does nothing when there is nothing to do. */
const EVERY_MS = 3_600_000;

/**
 * The purge (spec 08): thoughts that have been in the trash for thirty days are deleted for
 * good, and what they leave behind tells every device. The rule is in Postgres (`fd_purge`);
 * this only calls it. Running it twice changes nothing the second time.
 */
async function purge(): Promise<{ thoughts: number; ops: number } | null> {
  const config = getConfig();
  if (!config.configured || !config.supabaseUrl || !config.supabaseServiceRoleKey) return null;
  const { data, error } = await adminClient({
    supabaseUrl: config.supabaseUrl,
    supabaseServiceRoleKey: config.supabaseServiceRoleKey,
  }).rpc("fd_purge");
  if (error) throw new Error(error.message);
  return data as { thoughts: number; ops: number };
}

const env = (name: string, otherwise: string) => process.env[name]?.trim() || otherwise;
const net: Net = {
  fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(15_000) }),
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now: () => Date.now(),
};

/** The database as the outside jobs need it: the owner's switches, and the rows to fill. */
export function outsideDb(db: Db): RefineDb & WeatherDb {
  const must = <T>(answer: { data: T; error: { message: string } | null }): T => {
    if (answer.error) throw new Error(answer.error.message);
    return answer.data;
  };
  return {
    settings: async () =>
      must(await db.from("fd_settings").select("place_refine, weather").limit(1).maybeSingle()),
    unrefined: async (limit) =>
      must(
        await db
          .from("fd_places")
          .select("id, lat, lng")
          .eq("source", "device")
          .not("lat", "is", null)
          .not("lng", "is", null)
          .order("created_at")
          .limit(limit),
      ) ?? [],
    // Only a place the device named: the owner's own word for one is never replaced.
    refine: async (id, name) =>
      void must(
        await db
          .from("fd_places")
          .update({ name, source: "server" })
          .eq("id", id)
          .eq("source", "device"),
      ),
    keep: async (id) =>
      void must(
        await db.from("fd_places").update({ source: "server" }).eq("id", id).eq("source", "device"),
      ),
    withoutWeather: async (limit) =>
      must(
        await db
          .from("fd_thoughts")
          .select("id, lat, lng, written_at")
          .is("weather", null)
          .is("deleted_at", null)
          .not("lat", "is", null)
          .not("lng", "is", null)
          .order("written_at", { ascending: false })
          .limit(limit),
      ) ?? [],
    setWeather: async (id, weather) =>
      void must(await db.from("fd_thoughts").update({ weather }).eq("id", id)),
  };
}

/**
 * Place refinement and weather (spec 10): each asks an outside service, and only when the
 * owner has switched it on. Off, nothing leaves the server.
 */
async function outside(): Promise<string | null> {
  const config = getConfig();
  if (!config.configured || !config.supabaseUrl || !config.supabaseServiceRoleKey) return null;
  const db = outsideDb(
    adminClient({
      supabaseUrl: config.supabaseUrl,
      supabaseServiceRoleKey: config.supabaseServiceRoleKey,
    }),
  );
  const refined = await refinePlaces(db, net, {
    url: env("FEED_GEOCODER_URL", "https://nominatim.openstreetmap.org"),
    userAgent: env("FEED_GEOCODER_USER_AGENT", "Feed (self-hosted journal)"),
  });
  const weather = await fillWeather(db, net, {
    forecastUrl: env("FEED_WEATHER_URL", "https://api.open-meteo.com/v1/forecast"),
    archiveUrl: env("FEED_WEATHER_ARCHIVE_URL", "https://archive-api.open-meteo.com/v1/archive"),
  });
  return refined.refined + weather.filled > 0
    ? `${refined.refined} place(s) refined, ${weather.filled} thought(s) given their weather`
    : null;
}

/** When the last nudge was sent, kept on disk so that a restart does not send a second. */
const nudgeState: NudgeState = {
  sentOn: () => {
    try {
      return (
        (JSON.parse(readFileSync(dataPath("nudge.json"), "utf8")) as { sentOn?: string }).sentOn ??
        null
      );
    } catch {
      return null;
    }
  },
  sent: (date) => writeFileSync(dataPath("nudge.json"), `${JSON.stringify({ sentOn: date })}\n`),
};

/** The database as the nudge needs it. */
export function nudgeDb(db: Db): NudgeDb {
  return {
    settings: async () => {
      const { data, error } = await db
        .from("fd_settings")
        .select("nudges, nudge_from, nudge_to, nudge_days, nudge_tz")
        .limit(1)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return data;
    },
    subscriptions: async () => {
      const { data, error } = await db.from("fd_push_subscriptions").select("id, endpoint");
      if (error) throw new Error(error.message);
      return data ?? [];
    },
    forget: async (id) => void (await db.from("fd_push_subscriptions").delete().eq("id", id)),
  };
}

/** The day's nudge (spec 13). Looked at every minute; the database is asked only while today's has not gone. */
let nudgedFor: { date: string; tz: string } | undefined;
async function nudgeTick(): Promise<string | null> {
  const config = getConfig();
  if (!config.configured || !config.supabaseUrl || !config.supabaseServiceRoleKey) return null;
  // Today's has gone (or nudges were off when last looked, a quarter of an hour ago or less).
  if (nudgedFor && wallTime(Date.now(), nudgedFor.tz).date === nudgedFor.date) return null;
  const db = nudgeDb(
    adminClient({
      supabaseUrl: config.supabaseUrl,
      supabaseServiceRoleKey: config.supabaseServiceRoleKey,
    }),
  );
  const settings = await db.settings();
  if (!settings?.nudges) return null;
  const done = await nudge(
    { ...db, settings: async () => settings },
    {
      fetch: (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(15_000) }),
      now: () => Date.now(),
    },
    nudgeState,
    {
      keys: vapidKeys(),
      contact: env("FEED_PUSH_CONTACT", pushContact()),
      seed: appSecret().value,
    },
  );
  const sentOn = nudgeState.sentOn();
  if (sentOn && sentOn === wallTime(Date.now(), settings.nudge_tz).date)
    nudgedFor = { date: sentOn, tz: settings.nudge_tz };
  return done ? `the day's nudge went to ${done.sent} device(s)` : null;
}

/**
 * Meaning (spec 14): thoughts not yet read by the model are read, a run of under a minute at
 * a time and at its share of the processor. Off, or in the lite image, it asks the database
 * for the owner's switch and nothing else, and no model is loaded.
 */
let reading = false;
export async function meaningTick(): Promise<string | null> {
  if (reading) return null;
  const config = getConfig();
  if (!config.configured || !config.supabaseUrl || !config.supabaseServiceRoleKey) return null;
  const model = modelAtRest();
  if (!model) return null;
  const admin = adminClient({
    supabaseUrl: config.supabaseUrl,
    supabaseServiceRoleKey: config.supabaseServiceRoleKey,
  });
  const db = meaningDb(admin);
  if (!(await db.on()) || !(await db.ready())) return null;
  reading = true;
  try {
    const share = Number(env("FEED_MEANING_CPU", "0.5"));
    const done = await readThoughts(
      { ...db, on: async () => true },
      model,
      { now: () => Date.now(), wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)) },
      { ...MEANING_DEFAULTS, cpu: share > 0 && share <= 1 ? share : 0.5 },
    );
    const clock = {
      now: () => Date.now(),
      wait: (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
    };
    // When the reading is done, the sheet: laid out if it must be, and what is new put on it.
    const mapped =
      done && !done.more
        ? await mapThoughts(mapDb(admin), layout, model.name, clock, {
            ...MEANING_DEFAULTS,
            cpu: share > 0 && share <= 1 ? share : 0.5,
          })
        : null;
    const said = [
      done && done.read > 0
        ? `${done.read} thought(s) read for meaning${done.more ? ", more waiting" : ""}`
        : "",
      mapped?.fitted ? "the constellation laid out" : "",
      mapped && mapped.placed > 0 ? `${mapped.placed} thought(s) placed on it` : "",
    ].filter(Boolean);
    return said.length > 0 ? said.join("; ") : null;
  } finally {
    reading = false;
  }
}

/** Starts the loop: a minute after the server, then every hour. Never throws. */
export function startJobs(): void {
  const run = () => {
    void purge().then(
      (done) => {
        if (done && done.thoughts > 0)
          console.info(`[jobs] the trash was emptied of ${done.thoughts} thought(s)`);
      },
      (err: unknown) =>
        console.warn("[jobs] the purge did not run:", err instanceof Error ? err.message : err),
    );
    void outside().then(
      (done) => done && console.info(`[jobs] ${done}`),
      (err: unknown) =>
        console.warn(
          "[jobs] place and weather did not run:",
          err instanceof Error ? err.message : err,
        ),
    );
  };
  setInterval(() => {
    void nudgeTick().then(
      (done) => done && console.info(`[jobs] ${done}`),
      (err: unknown) =>
        console.warn("[jobs] the nudge did not run:", err instanceof Error ? err.message : err),
    );
  }, 60_000).unref();
  setInterval(() => {
    void meaningTick().then(
      (done) => done && console.info(`[jobs] ${done}`),
      (err: unknown) =>
        console.warn("[jobs] meaning did not run:", err instanceof Error ? err.message : err),
    );
  }, 60_000).unref();
  setTimeout(run, 60_000).unref();
  setInterval(run, EVERY_MS).unref();
}

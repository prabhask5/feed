// Stand-ins for the services that Feed asks and that are not its own: the geocoder (Nominatim), the
// weather (Open-Meteo), and the Supabase an owner brings. Each answers as the real one was seen to, and
// fails on request, so that every failure somebody can meet can be seen without the real service.
//
//   pnpm stand-ins                      starts them; the README beside this file has the addresses
//   pnpm stand-ins fail weather busy    from now on; slow, refused, half, busy,
//                                       denied, down, wrong
//   pnpm stand-ins well                 all of them answer again
//
// The Supabase is the local stack's (`pnpm stack:up`) behind a door that can be shut: what answers is
// the real thing, and only the failures are played.
import { createServer, type IncomingMessage, request, type ServerResponse } from "node:http";
import { connect, type AddressInfo, type Socket } from "node:net";
import { fileURLToPath } from "node:url";

const SERVICES = ["geocoder", "weather", "supabase"] as const;
export type Service = (typeof SERVICES)[number];
export const WAYS = ["slow", "refused", "half", "busy", "denied", "down", "wrong"] as const;
/**
 * `slow`: the right answer, late. `refused`: the connection is ended with no answer. `half`: the answer
 * is cut off in the middle. `busy`: 429, in the service's own words. `denied`: 403, for whoever asks.
 * `down`: 5xx, in its own words. `wrong`: a
 * page of something in between, with a 200, where data was asked for.
 */
export type Way = (typeof WAYS)[number];
interface Failure {
  way: Way;
  /** How late a slow answer is. */
  ms: number;
  /** How many answers fail before all is well again; for ever, when it is not said. */
  times: number;
  /** Only what is asked under an address that begins so, `/rest/v1/` say. */
  under: string;
}
interface Answer {
  status: number;
  body: string;
  headers?: Record<string, string>;
}

const json = (status: number, body: unknown, headers?: Record<string, string>): Answer => ({
  status,
  body: JSON.stringify(body),
  headers: { "Content-Type": "application/json; charset=utf-8", ...headers },
});

// ── the geocoder: Nominatim, as it answered on 31 December 2026 ─────────────
const STREETS = ["Lantern Row", "Mill Lane", "Orchard Street", "Harbour Steps"];
const QUARTERS = ["Eastwick", "Old Harbour", "Lower Mill", "St Anne’s"];
function geocoder(url: URL): Answer {
  const [lat, lon] = [Number(url.searchParams.get("lat")), Number(url.searchParams.get("lon"))];
  // Far from any land it says so, with a 200.
  if (lat < -45 && lon < -100) return json(200, { error: "Unable to geocode" });
  // The same names for the same spot, each time.
  const n = Math.abs(Math.round(lat * 1000) * 31 + Math.round(lon * 1000));
  const [road, suburb] = [STREETS[n % 4] as string, QUARTERS[(n >> 2) % 4] as string];
  const address = {
    road,
    suburb,
    city: "Port Example",
    state: "Example",
    postcode: "EX1 1AA",
    country: "Exampleland",
    country_code: "ex",
  };
  return json(200, {
    place_id: n,
    licence: "Data © OpenStreetMap contributors, ODbL 1.0. http://osm.org/copyright",
    osm_type: "way",
    osm_id: n,
    lat: String(lat),
    lon: String(lon),
    category: "highway",
    type: "residential",
    place_rank: 26,
    importance: 0.05,
    addresstype: "road",
    name: road,
    display_name: `${road}, ${suburb}, Port Example, Example, EX1 1AA, Exampleland`,
    address,
    boundingbox: [String(lat), String(lat), String(lon), String(lon)],
  });
}

// ── the weather: Open-Meteo, as it answered on 1 and 31 December 2026 ───────
const DAY = 86_400_000;
const CODES = [0, 1, 2, 3, 45, 61, 71, 95];
function weather(url: URL): Answer {
  const date = url.searchParams.get("start_date") ?? "";
  const at = Date.parse(date);
  const isArchive = url.pathname.endsWith("/archive");
  if (Number.isNaN(at) || (isArchive && date < "1940-01-01"))
    return json(400, {
      error: true,
      reason: `Parameter 'start_date' is out of allowed range from 1940-01-01 to ${new Date().toISOString().slice(0, 10)}`,
    });
  // The archive is some days behind, and this is how it says so.
  if (isArchive && Date.now() - at < 6 * DAY)
    return json(500, { error: true, reason: "Something went wrong." });
  const [lat, lng] = [
    Number(url.searchParams.get("latitude")),
    Number(url.searchParams.get("longitude")),
  ];
  const n = Math.abs(Math.round(at / DAY) + Math.round(lat * 10) * 7 + Math.round(lng * 10));
  const hours = Array.from({ length: 24 }, (_, hour) => hour);
  return json(200, {
    latitude: lat,
    longitude: lng,
    generationtime_ms: 0.2,
    utc_offset_seconds: 0,
    timezone: "GMT",
    timezone_abbreviation: "GMT",
    elevation: 12,
    hourly_units: {
      time: "iso8601",
      temperature_2m: "°C",
      weather_code: "wmo code",
      wind_speed_10m: "km/h",
    },
    hourly: {
      time: hours.map((hour) => `${date}T${String(hour).padStart(2, "0")}:00`),
      temperature_2m: hours.map((hour) => (n % 20) + Math.round(Math.sin(hour / 4) * 30) / 10),
      weather_code: hours.map((hour) => CODES[(n + (hour >> 3)) % CODES.length]),
      wind_speed_10m: hours.map((hour) => 5 + ((n + hour) % 9)),
    },
  });
}

// ── how each of them fails ──────────────────────────────────────────────────
/** What the geocoder's own edge sends now and then, seen on 31 December 2026. */
const PAGE = `<?xml version="1.0" encoding="utf-8"?>
<html>
  <head><title>629 Unknown Error</title></head>
  <body><h1>Error 629 Unknown Error</h1><hr><p>Varnish cache server</p></body>
</html>
`;
const html = (status: number): Answer => ({
  status,
  body: PAGE,
  headers: { "Content-Type": "text/html; charset=utf-8" },
});
const FAILS: Record<Service, Record<"busy" | "denied" | "down", Answer>> = {
  geocoder: { busy: html(429), denied: html(403), down: html(503) },
  weather: {
    busy: json(
      429,
      { reason: "Daily API request limit exceeded. Please try again tomorrow.", error: true },
      { "Retry-After": "57676" },
    ),
    denied: html(403),
    down: json(500, { error: true, reason: "Something went wrong." }),
  },
  // (Written from the documents of GoTrue and Kong: neither was seen to.)
  supabase: {
    busy: json(429, {
      code: 429,
      error_code: "over_request_rate_limit",
      msg: "Request rate limit reached",
    }),
    denied: html(403),
    down: json(503, { message: "name resolution failed" }),
  },
};

export interface StandIns {
  /** The address to give as `FEED_GEOCODER_URL`. */
  geocoder: string;
  /** The addresses to give as `FEED_WEATHER_URL` and `FEED_WEATHER_ARCHIVE_URL`. */
  forecast: string;
  archive: string;
  /** The address to give setup, in the place of the local stack's. */
  supabase: string;
  /** What each was asked, in order: the address without the server. */
  asked: Record<Service, string[]>;
  /** One of them fails from now on, or answers again when no way is said. */
  fail: (service: Service, way?: Way, more?: Partial<Omit<Failure, "way">>) => void;
  /** All of them answer again. */
  well: () => void;
  stop: () => Promise<void>;
}

export async function startStandIns({
  port = 0,
  supabasePort = 0,
  stack = "http://127.0.0.1:24421",
}: {
  /** Any free one, when it is not said. */
  port?: number;
  supabasePort?: number;
  /** The Supabase behind the door. */
  stack?: string;
} = {}): Promise<StandIns> {
  const failing: Partial<Record<Service, Failure>> = {};
  const asked: StandIns["asked"] = { geocoder: [], weather: [], supabase: [] };
  const open = new Set<Socket>();
  const waiting = new Set<ReturnType<typeof setTimeout>>();

  /** How this one fails, if it does; one that fails a few times is counted down. */
  const failureOf = (service: Service, path: string): Failure | undefined => {
    const now = failing[service];
    if (!now || !path.startsWith(now.under)) return undefined;
    if (--now.times <= 0) delete failing[service];
    return now;
  };

  async function send(
    service: Service,
    path: string,
    from: IncomingMessage,
    to: ServerResponse,
    answer: () => Answer | Promise<Answer>,
  ): Promise<void> {
    asked[service].push(path);
    // What a browser asks before it asks is no question to the service.
    const failure = from.method === "OPTIONS" ? undefined : failureOf(service, path);
    if (failure?.way === "refused") return void from.socket.destroy();
    if (failure?.way === "slow")
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => (waiting.delete(timer), resolve()), failure.ms);
        waiting.add(timer);
      });
    const played =
      failure?.way === "wrong"
        ? html(200)
        : failure?.way === "busy" || failure?.way === "denied" || failure?.way === "down"
          ? FAILS[service][failure.way]
          : undefined;
    const { status, body, headers } = played ?? (await answer());
    const bytes = Buffer.from(body);
    to.writeHead(status, {
      // A page of another address may read a failure too. (The real answer says that itself.)
      ...(played && from.headers.origin && { "Access-Control-Allow-Origin": from.headers.origin }),
      ...headers,
      "Content-Length": bytes.length,
    });
    if (failure?.way !== "half") return void to.end(bytes);
    // It says how long it is, and ends before that.
    to.write(bytes.subarray(0, Math.floor(bytes.length / 2)), () => from.socket.destroy());
  }

  const fail: StandIns["fail"] = (service, way, more) => {
    if (!way) return void delete failing[service];
    failing[service] = { way, ms: 20_000, times: Infinity, under: "/", ...more };
    // What is open to a Supabase that goes away is over as well.
    if (service === "supabase" && way !== "slow") for (const each of open) each.destroy();
  };
  const well = () => {
    for (const each of SERVICES) delete failing[each];
  };

  // The two small ones, and the door to say how they fail.
  const small = createServer((from, to) => {
    const url = new URL(from.url ?? "/", "http://stand-in.example.com");
    const path = url.pathname + url.search;
    const [, first, service, way] = url.pathname.split("/");
    if (first === "geocoder") return void send("geocoder", path, from, to, () => geocoder(url));
    if (first === "weather") return void send("weather", path, from, to, () => weather(url));
    const isService = SERVICES.includes(service as Service);
    if (from.method === "PUT" && first === "well") well();
    else if (from.method === "PUT" && first === "fail" && isService && WAYS.includes(way as Way))
      fail(service as Service, way as Way);
    else {
      to.writeHead(404, { "Content-Type": "text/plain" });
      return void to.end(`PUT /fail/<${SERVICES.join("|")}>/<${WAYS.join("|")}>, or PUT /well\n`);
    }
    to.writeHead(204).end();
  });

  // The Supabase: everything goes on to the local stack, and comes back as it was answered.
  const target = new URL(stack);
  const door = createServer((from, to) => {
    const path = from.url ?? "/";
    const whole: Buffer[] = [];
    from.on("data", (part: Buffer) => whole.push(part));
    from.on("end", () => {
      const answer = () =>
        new Promise<Answer>((resolve) => {
          const on = request(
            { host: target.hostname, port: target.port, path, method: from.method },
            (back) => {
              const parts: Buffer[] = [];
              back.on("data", (part: Buffer) => parts.push(part));
              back.on("end", () => {
                const { "transfer-encoding": _, "content-length": __, ...headers } = back.headers;
                resolve({
                  status: back.statusCode ?? 502,
                  body: Buffer.concat(parts).toString("utf8"),
                  headers: headers as Record<string, string>,
                });
              });
            },
          );
          for (const [name, value] of Object.entries(from.headers))
            // (Not packed, so that it can be read, and cut in half.)
            if (value !== undefined && name !== "accept-encoding") on.setHeader(name, value);
          on.on("error", () => resolve(FAILS.supabase.down));
          on.end(Buffer.concat(whole));
        });
      void send("supabase", path, from, to, answer);
    });
  });
  // Live updates are a line that stays open.
  door.on("upgrade", (from: IncomingMessage, socket: Socket, head: Buffer) => {
    const path = from.url ?? "/";
    asked.supabase.push(path);
    const failure = failureOf("supabase", path);
    if (failure && failure.way !== "slow") return void socket.destroy();
    const on = connect(Number(target.port), target.hostname, () => {
      const lines = [`${from.method} ${path} HTTP/1.1`];
      for (let i = 0; i < from.rawHeaders.length; i += 2)
        lines.push(`${from.rawHeaders[i]}: ${from.rawHeaders[i + 1]}`);
      on.write(`${lines.join("\r\n")}\r\n\r\n`);
      on.write(head);
      socket.pipe(on).pipe(socket);
    });
    for (const [one, other] of [
      [socket, on],
      [on, socket],
    ] as const) {
      open.add(one);
      one.on("error", () => other.destroy());
      one.on("close", () => (open.delete(one), other.destroy()));
    }
  });

  const listens = (server: typeof small, at: number) =>
    new Promise<string>((resolve, reject) => {
      server.once("error", reject);
      server.listen(at, "127.0.0.1", () =>
        resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`),
      );
    });
  const [first, supabase] = [await listens(small, port), await listens(door, supabasePort)];
  return {
    geocoder: `${first}/geocoder`,
    forecast: `${first}/weather/v1/forecast`,
    archive: `${first}/weather/v1/archive`,
    supabase,
    asked,
    fail,
    well,
    stop: async () => {
      for (const each of waiting) clearTimeout(each);
      for (const each of open) each.destroy();
      await Promise.all(
        [small, door].map((server) => {
          const closed = new Promise((resolve) => server.close(resolve));
          server.closeAllConnections();
          return closed;
        }),
      );
    },
  };
}

// ── from the command line ───────────────────────────────────────────────────
const [PORT, SUPABASE_PORT] = [24431, 24432];
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [what, ...rest] = process.argv.slice(2);
  if (what) {
    const answer = await fetch(`http://127.0.0.1:${PORT}/${[what, ...rest].join("/")}`, {
      method: "PUT",
    }).catch(() => undefined);
    if (!answer?.ok) {
      console.error(answer ? await answer.text() : "They are not running: pnpm stand-ins");
      process.exitCode = 1;
    }
  } else {
    const made = await startStandIns({ port: PORT, supabasePort: SUPABASE_PORT });
    console.info(`FEED_GEOCODER_URL=${made.geocoder}
FEED_WEATHER_URL=${made.forecast}
FEED_WEATHER_ARCHIVE_URL=${made.archive}
SUPABASE_URL=${made.supabase}`);
  }
}

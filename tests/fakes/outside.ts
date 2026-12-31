// The two services Feed asks something of, pretended: a geocoder that answers as Nominatim does,
// and Open-Meteo's weather. The same question has the same answer each time, nothing leaves the
// computer, and it can be told to fail in the ways the real ones do:
//
//   node tests/fakes/outside.ts 4090
//   curl -X POST 'http://127.0.0.1:4090/fail?how=busy'     # busy, broken, half, slow, or nothing: well again
//
// docs/development.md says how the app is pointed at it.
import http from "node:http";

/** Too many questions (429), an error of its own (500), an answer cut off in the middle, or half a minute's wait. */
type Trouble = "" | "busy" | "broken" | "half" | "slow";
const TROUBLES: string[] = ["", "busy", "broken", "half", "slow"];
const SLOW_MS = 30_000;

const QUARTERS = ["Harbour Side", "Mill Lane", "Abbey Fields", "Old Station", "Lantern Hill"];
const TOWNS = ["Northport", "Ashby", "Fairwater"];
/** Weather codes as Open-Meteo has them: clear, cloudy, fog, rain, snow, a storm. */
const SKIES = [0, 3, 45, 61, 71, 95];

/** The same number for the same words. */
const pick = (words: string, of: number) =>
  [...words].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % of;

function place(lat: string, lon: string) {
  const at = `${lat},${lon}`;
  const town = TOWNS[pick(at, TOWNS.length)];
  // Far out there is only a town, which the device knew already.
  if (Math.abs(Number(lat)) > 70) return { address: { town } };
  return { address: { neighbourhood: QUARTERS[pick(at, QUARTERS.length)], city: town } };
}

function weather(q: URLSearchParams) {
  const day = q.get("start_date") ?? "2026-01-01";
  const at = `${q.get("latitude")},${q.get("longitude")},${day}`;
  const hours = Array.from({ length: 24 }, (_, h) => h);
  const warm = (h: number) => pick(at, 25) - 5 + 6 * Math.sin(((h - 8) / 12) * Math.PI);
  return {
    hourly: {
      time: hours.map((h) => `${day}T${String(h).padStart(2, "0")}:00`),
      temperature_2m: hours.map((h) => Math.round(warm(h) * 10) / 10),
      weather_code: hours.map(() => SKIES[pick(at, SKIES.length)]),
      wind_speed_10m: hours.map((h) => 4 + pick(`${at} ${h}`, 20)),
    },
  };
}

export async function outside(port = 0) {
  let trouble: Trouble = "";
  /** What was asked for, in turn. */
  const asked: string[] = [];
  const server = http.createServer((req, res) => {
    const { pathname, searchParams: q } = new URL(req.url ?? "/", "http://outside.example.com");
    const say = (status: number, body: unknown) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (req.method === "POST" && pathname === "/fail") {
      const how = q.get("how") ?? "";
      if (!TROUBLES.includes(how))
        return say(400, { error: "busy, broken, half, slow or nothing" });
      trouble = how as Trouble;
      return say(200, { how });
    }
    asked.push(pathname);
    let answer: unknown;
    if (pathname === "/reverse") answer = place(q.get("lat") ?? "", q.get("lon") ?? "");
    else if (pathname === "/forecast" || pathname === "/archive") answer = weather(q);
    else return say(404, { error: "nobody asks that" });
    if (trouble === "busy") return say(429, { error: "too many requests" });
    if (trouble === "broken") return say(500, { error: "an error of its own" });
    if (trouble === "slow") return void setTimeout(() => say(200, answer), SLOW_MS).unref();
    if (trouble === "") return say(200, answer);
    const text = JSON.stringify(answer);
    res.writeHead(200, { "Content-Type": "application/json", "Content-Length": text.length });
    res.write(text.slice(0, text.length / 2), () => res.destroy());
  });
  await new Promise<void>((up) => server.listen(port, "127.0.0.1", up));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("it has no port");
  return {
    url: `http://127.0.0.1:${address.port}`,
    asked,
    fail: (how: Trouble) => void (trouble = how),
    close: () =>
      new Promise<void>((down) => {
        server.close(() => down());
        server.closeAllConnections();
      }),
  };
}

if (process.argv[1]?.endsWith("outside.ts")) {
  const { url } = await outside(Number(process.argv[2] ?? 4090));
  console.info(`[outside] ${url}: places and weather, all invented`);
}

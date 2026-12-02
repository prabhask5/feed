// The weather on a thought (spec 10), as the server writes it and the stamp draws it.

/** The glyphs the toolkit can draw (`packages/paper/src/sky.ts`). */
export type WeatherKind = "clear" | "cloud" | "rain" | "snow" | "storm" | "fog" | "wind";

/** What `fd_thoughts.weather` holds once the weather job has been by. */
export interface ThoughtWeather {
  /** Null when the service had nothing for that hour and place, so that it is not asked again. */
  kind: WeatherKind | null;
  /** Degrees Celsius, to a tenth. */
  temp_c: number | null;
}

/** From the World Meteorological Organization's weather code, and the wind in km/h. */
export function weatherKind(code: number, windKmh = 0): WeatherKind {
  if (code >= 95) return "storm";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return "rain";
  if (code === 45 || code === 48) return "fog";
  // A dry sky with a gale under it is remembered for the wind.
  if (windKmh >= 40) return "wind";
  return code >= 2 ? "cloud" : "clear";
}

/** Whether a thought's weather, as stored, is weather to draw. */
export function readWeather(stored: unknown): { kind: WeatherKind; temp_c: number | null } | null {
  if (!stored || typeof stored !== "object") return null;
  const { kind, temp_c } = stored as Partial<ThoughtWeather>;
  if (typeof kind !== "string") return null;
  return { kind, temp_c: typeof temp_c === "number" ? temp_c : null };
}

/** The temperature as the owner's part of the world writes it: "14°", or Fahrenheit in a few countries. */
export function temperature(tempC: number, locale: string): string {
  const fahrenheit = /-(US|BS|BZ|KY|PW|LR)\b/i.test(locale);
  return `${Math.round(fahrenheit ? (tempC * 9) / 5 + 32 : tempC)}°`;
}

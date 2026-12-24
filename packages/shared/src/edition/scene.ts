// What the picture of a day is of (spec 23). It follows from the lead thought alone: its hour,
// the moon and the weather over it, and the kind of place it was written in.
import { type WeatherKind } from "../weather.ts";
import { moonOn } from "./words.ts";

export const SKIES = ["clear", "cloud", "rain", "snow"] as const;
export type Sky = (typeof SKIES)[number];

/** What stands along the foot of the picture. */
export const GROUNDS = ["roofs", "towers", "train", "shop", "trees"] as const;
export type Ground = (typeof GROUNDS)[number];

export interface Scene {
  /** The hour of the day with its minutes, 0 to 24. */
  hour: number;
  /** The moon's phase: 0 new, 0.5 full. */
  moon: number;
  sky: Sky;
  ground: Ground;
  /** What makes one row of roofs differ from another. */
  seed: string;
}

const SKY_OF: Record<WeatherKind, Sky> = {
  clear: "clear",
  wind: "clear",
  cloud: "cloud",
  fog: "cloud",
  rain: "rain",
  storm: "rain",
  snow: "snow",
};

/** Words in a place's name that say what kind of place it is. The first that fits is it. */
const KINDS: [Ground, RegExp][] = [
  ["roofs", /\b(home|house|flat|apartment|my place)\b/i],
  ["train", /\b(trains?|station|railway|metro|subway|tram|underground|platform|airport|bus)\b/i],
  ["shop", /\b(shop|store|market|bakery|caf[eé]|coffee|bar|pub|restaurant|bookshop|library)\b/iu],
  ["towers", /\b(work|office|studio|school|campus|university|college|downtown|hospital|tower)\b/i],
  [
    "trees",
    /\b(out|outside|park|gardens?|woods?|forest|trail|river|lake|beach|harbour|harbor|meadows?|mount|hill|seat|island)\b/i,
  ],
];

/** What stands in the picture of a thought written at a place. The same name is always the same. */
export function groundOf(place: string | null): Ground {
  if (!place) return "roofs";
  for (const [ground, words] of KINDS) if (words.test(place)) return ground;
  let sum = 0;
  for (const letter of place) sum = (sum * 31 + letter.charCodeAt(0)) >>> 0;
  return GROUNDS[sum % GROUNDS.length] as Ground;
}

export function sceneOf(thought: {
  day: string;
  minutes: number;
  place: string | null;
  weather: WeatherKind | null;
}): Scene {
  const ground = groundOf(thought.place);
  return {
    hour: thought.minutes / 60,
    moon: moonOn(thought.day),
    sky: thought.weather ? SKY_OF[thought.weather] : "clear",
    ground,
    seed: `${thought.day}${thought.place ?? ground}`,
  };
}

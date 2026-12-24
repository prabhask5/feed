// Two invented weeks of thoughts, for the pressroom.
import { type BackPage } from "@feed/shared/edition/back-page";
import { type Entry, newestFirst } from "@feed/shared/edition/paper";
import { rng } from "@feed/shared/rng";
import { type WeatherKind } from "@feed/shared/weather";
import { type Month, type Told } from "@/lib/edition/read";

const PLACES = { home: "Home", train: "Train", out: "Out", work: "Work", bakery: "Bakery" };

const WRITTEN: [
  day: string,
  time: string,
  place: keyof typeof PLACES,
  sky: WeatherKind,
  text: string,
][] = [
  ["2026-12-08", "0:59", "home", "cloud", "Gloves are socks that went to college."],
  [
    "2026-12-08",
    "20:15",
    "home",
    "cloud",
    "Overheard: “We’re not lost, we’re early to somewhere else.”",
  ],
  [
    "2026-12-08",
    "21:33",
    "home",
    "cloud",
    "The moon was out at noon, like it had the wrong shift.",
  ],
  ["2026-12-08", "23:47", "home", "cloud", "A half finished book is a paused conversation."],
  [
    "2026-12-09",
    "18:21",
    "train",
    "rain",
    "Nobody has ever been in a good mood while untangling a cable.",
  ],
  ["2026-12-09", "21:08", "out", "rain", "Fog makes the city look like it hasn’t been drawn yet."],
  [
    "2026-12-10",
    "7:13",
    "train",
    "cloud",
    "Idea: a radio station that plays only the last thirty seconds of songs.",
  ],
  [
    "2026-12-10",
    "14:55",
    "out",
    "cloud",
    "The escalator was broken so it became stairs with ambition.",
  ],
  ["2026-12-10", "17:26", "train", "cloud", "Bread is a loud smell."],
  ["2026-12-11", "19:17", "out", "rain", "Maybe nostalgia is just missing how much time you had."],
  [
    "2026-12-12",
    "6:15",
    "home",
    "clear",
    "Overheard: “I’d be great at mornings if they started later.”",
  ],
  ["2026-12-12", "8:43", "train", "clear", "Umbrellas are a tiny roof you have to carry yourself."],
  [
    "2026-12-13",
    "19:48",
    "home",
    "rain",
    "The quietest part of the day is right after the fridge stops humming.",
  ],
  ["2026-12-14", "17:32", "home", "clear", "Every bridge is a very confident road."],
  [
    "2026-12-14",
    "18:32",
    "out",
    "clear",
    "Idea: a calendar that only shows the days you are looking forward to.",
  ],
  ["2026-12-16", "14:00", "out", "clear", "The word “awkward” looks awkward."],
  ["2026-12-17", "9:37", "bakery", "rain", "Maps should show where the good shade is."],
  [
    "2026-12-17",
    "16:12",
    "home",
    "rain",
    "Overheard: “It’s not a big dog, it’s just very present.”",
  ],
  [
    "2026-12-18",
    "18:05",
    "train",
    "snow",
    "My plant leans toward the window like it is listening.",
  ],
  ["2026-12-18", "18:52", "home", "snow", "A queue is a group of strangers agreeing on time."],
  [
    "2026-12-19",
    "21:18",
    "home",
    "clear",
    "What if every key on the ring opens something, just not here.",
  ],
  ["2026-12-20", "8:29", "home", "clear", "You never see a baby pigeon and nobody talks about it."],
  [
    "2026-12-20",
    "10:14",
    "work",
    "clear",
    "The dishwasher sounds like it is thinking something over.",
  ],
  ["2026-12-20", "19:22", "home", "clear", "Soup is the only meal that can also be weather."],
  ["2026-12-20", "20:27", "home", "clear", "Somebody has to be the last person to use every word."],
  [
    "2026-12-21",
    "23:12",
    "home",
    "rain",
    "Shortest day of the year and I still spent an hour of it looking for my keys.",
  ],
  ["2026-12-22", "7:48", "out", "snow", "Cold enough today that the puddles had lids."],
  ["2026-12-22", "13:05", "work", "cloud", "Every elevator is a very small room that goes places."],
  [
    "2026-12-22",
    "21:40",
    "home",
    "cloud",
    "“Fridge” has a d in it and “refrigerator” doesn’t. Who approved this?",
  ],
  ["2026-12-23", "8:21", "train", "clear", "Idea: a lamp that dims when the sun outside does."],
  ["2026-12-23", "12:34", "out", "clear", "Do pigeons know they live in a city?"],
  [
    "2026-12-23",
    "16:10",
    "bakery",
    "clear",
    "The bakery smells like six in the morning, even at four in the afternoon.",
  ],
  [
    "2026-12-23",
    "18:15",
    "train",
    "clear",
    "Overheard at the station: “I’m not late, I’m early for the next one.”",
  ],
  ["2026-12-23", "22:52", "home", "clear", "The moon looks like someone left a light on for us."],
];

export const TODAY = "2026-12-23";

const entry = ([day, time, place, weather, body]: (typeof WRITTEN)[number], i: number): Entry => {
  const [hour, minute] = time.split(":").map(Number) as [number, number];
  return {
    id: `s${i}`,
    body,
    day,
    minutes: hour * 60 + minute,
    writtenAt: Date.parse(`${day}T00:00Z`) + (hour * 60 + minute) * 60_000,
    place: PLACES[place],
    weather,
    leads: false,
    sketch: null,
  };
};

export const ENTRIES: Entry[] = WRITTEN.map(entry);

/** A thought written now. */
export const written = (text: string): Entry =>
  entry([TODAY, "23:02", "home", "clear", text], ENTRIES.length);

/** The thoughts of a day, the newest first. */
export const onDay = (day: string, from = ENTRIES): Entry[] =>
  from.filter((each) => each.day === day).sort(newestFirst);

/** A story as it is read from the device. */
export const told = (of: Entry): Told => ({
  entry: of,
  revisions: [],
  row: {
    id: of.id,
    body: of.body,
    sketch_id: null,
    written_at: new Date(of.writtenAt).toISOString(),
    tz: "UTC",
    local_date: of.day,
    lat: null,
    lng: null,
    accuracy_m: null,
    place_id: null,
    weather: null,
    reply_to: null,
    prompt_id: null,
    map_x: null,
    map_y: null,
    pinned: false,
    source: "app",
    revision: 1,
    tags: [],
    created_at: "",
    updated_at: "",
    deleted_at: null,
    edit_conflict: false,
    seq: 1,
  },
});

/** The month's papers, the newest first, and what leads each. */
export function months(from: Entry[]): Month[] {
  const days = [...new Set(from.map((each) => each.day))].sort().reverse();
  if (days.length === 0) return [];
  return [
    {
      month: "2026-12",
      count: from.length,
      days: days.map((day) => ({ day, count: onDay(day, from).length })),
    },
  ];
}
export const leadsOf = (from: Entry[]): Map<string, string> =>
  new Map(from.map((each) => [each.day, onDay(each.day, from)[0]?.body ?? ""]));

/** The year up to today, a square a day; about two days in three have a thought in them. */
const chance = rng(2026);
const squares: BackPage["squares"] = Array.from({ length: 357 }, (_, day) =>
  day === 356 || chance.chance(0.64) ? "written" : "quiet",
);
export const YEAR: BackPage = {
  year: 2026,
  thoughts: 406,
  squares,
  written: squares.filter((square) => square === "written").length,
  clues: [
    {
      kind: "weekday",
      clue: "Your busiest day of the week",
      answer: "WEDNESDAY",
      note: "77 of 406",
    },
    {
      kind: "hour",
      clue: "The hour your head is loudest",
      answer: "ELEVEN",
      note: "51 came after 11 pm",
    },
    { kind: "place", clue: "Where most of it happens", answer: "HOME", note: "204 of 406" },
  ],
};

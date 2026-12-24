// Two invented weeks of thoughts, for the pressroom.
import { type Ground, type Sky, type Square } from "@feed/press";
import { rng } from "@feed/shared/rng";

export interface Story {
  id: string;
  /** `YYYY-MM-DD`. */
  day: string;
  hour: number;
  minute: number;
  where: string;
  ground: Ground;
  sky: Sky;
  text: string;
}

const PLACES = {
  home: ["at home", "roofs"],
  train: ["on the train", "train"],
  out: ["out", "trees"],
  work: ["at work", "towers"],
  bakery: ["at the bakery", "shop"],
} as const satisfies Record<string, readonly [string, Ground]>;

const WRITTEN: [day: string, time: string, place: keyof typeof PLACES, sky: Sky, text: string][] = [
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

const story = ([day, time, place, sky, text]: (typeof WRITTEN)[number], i: number): Story => {
  const [hour, minute] = time.split(":").map(Number) as [number, number];
  const [where, ground] = PLACES[place];
  return { id: `s${i}`, day, hour, minute, where, ground, sky, text };
};

export const STORIES: Story[] = WRITTEN.map(story);

/** A thought written now. */
export const written = (text: string): Story =>
  story([TODAY, "23:02", "home", "clear", text], STORIES.length);

/** The thoughts of a day, the newest first. */
export const onDay = (day: string, from = STORIES): Story[] =>
  from.filter((s) => s.day === day).sort((a, b) => b.hour * 60 + b.minute - a.hour * 60 - a.minute);

/** What a page is laid out with until its words have been read: a usual day, and no words. */
export const GUESS: Story[] = [58, 66, 40, 70, 46].map((letters, i) => ({
  ...story([TODAY, `${20 - i * 3}:30`, "home", "clear", "nnnn ".repeat(letters / 5).trim()], i),
  id: `guess-${i}`,
}));

/** The year up to today, a square a day; about two days in three have a thought in them. */
const chance = rng(2026);
export const YEAR: Square[] = Array.from({ length: 357 }, (_, day) =>
  day === 356 ? "today" : chance.chance(0.64) ? "written" : "quiet",
);

export const CLUES = [
  ["Your busiest day of the week", "Wednesday", "77 of 406"],
  ["The hour your head is loudest", "Eleven", "51 came after 11 pm"],
  ["Where most of it happens", "Home", ""],
] as const;

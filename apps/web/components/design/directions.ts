// The three directions of the design milestone. They share the toolkit and the screens, and
// differ in paper, palette, lettering and how much is collected on the page.
import { type Attachment, type StampShape, type ToolName } from "@feed/paper";

export interface Direction {
  id: "a" | "b" | "c";
  name: string;
  character: string;
  /** The stock of the page itself. */
  page: string;
  /** The stocks a thought's scrap may be cut from. Empty when thoughts are written on the page. */
  scraps: readonly string[];
  attachments: readonly Attachment[];
  stamp: StampShape;
  /** How many stamp inks and coloured pencils the direction has (CSS `--stamp-n`, `--pencil-n`). */
  stampInks: number;
  pencils: number;
  /** The tool margin doodles are drawn with, how big, and on one thought in how many. */
  tool: ToolName;
  doodleSize: number;
  doodleEvery: number;
  /** The pen of the year numerals. */
  numerals: { weight: number; looseness: number };
  /** The width of a character of the stamp face, in ems. */
  stampAdvance: number;
  /** Whether a watercolour wash sits behind each day's heading. */
  washes: boolean;
  faces: { reading: string; hand: string; stamp: string };
}

export const DIRECTIONS: Record<Direction["id"], Direction> = {
  a: {
    id: "a",
    name: "Field notebook",
    character: "Cream dot-grid paper, graphite, one black ink and a red pencil. Quiet and precise.",
    page: "dot-grid",
    scraps: [],
    attachments: ["none"],
    stamp: "rectangle",
    stampInks: 1,
    pencils: 1,
    tool: "pencil",
    doodleSize: 44,
    doodleEvery: 5,
    numerals: { weight: 7, looseness: 0.7 },
    stampAdvance: 0.6,
    washes: false,
    faces: { reading: "Newsreader", hand: "Caveat", stamp: "Courier Prime" },
  },
  b: {
    id: "b",
    name: "Scrapbook",
    character:
      "Index cards, torn lined and graph paper on kraft, washi tape, clips and stamps in several inks.",
    page: "kraft",
    scraps: ["index-card", "lined", "graph", "plain"],
    attachments: ["tape", "tape", "clip", "pin", "corners", "staple", "none"],
    stamp: "ticket",
    stampInks: 3,
    pencils: 5,
    tool: "pencil",
    doodleSize: 46,
    doodleEvery: 3,
    numerals: { weight: 11, looseness: 1.3 },
    stampAdvance: 0.6,
    washes: false,
    faces: { reading: "Literata", hand: "Kalam", stamp: "Special Elite" },
  },
  c: {
    id: "c",
    name: "Artist's sketchbook",
    character:
      "Heavy toothy paper, charcoal and graphite, loose watercolour washes, gestural lettering.",
    page: "watercolour",
    scraps: [],
    attachments: ["none"],
    stamp: "rectangle",
    stampInks: 1,
    pencils: 2,
    tool: "chalk",
    doodleSize: 64,
    doodleEvery: 3,
    numerals: { weight: 15, looseness: 2 },
    stampAdvance: 0.44,
    washes: true,
    faces: { reading: "Fraunces", hand: "Shadows Into Light", stamp: "Barlow Condensed" },
  },
};

export const SCREENS = {
  feed: "Feed",
  year: "A year's title page",
  compose: "Composer and stamp",
  sketch: "Sketch in progress",
  search: "Search results",
  places: "Places map",
  almanac: "A year book",
  lock: "Lock screen",
  night: "Night feed",
  type: "Type specimen",
} as const;

export type Screen = keyof typeof SCREENS;

// The look of Feed: an artist's sketchbook. Heavy toothy paper, charcoal and graphite, loose
// watercolour washes and gestural lettering (spec 03). These are the choices the screens share.

export const LOOK = {
  /** The tool margin doodles and rules are drawn with. */
  tool: "chalk",
  /** How big a margin doodle is, and on one thought in how many it appears. */
  doodleSize: 64,
  doodleEvery: 3,
  /** The pen of the year numerals. */
  numerals: { weight: 15, looseness: 2 },
  /** The width of a character of the stamp face, in ems. */
  stampAdvance: 0.44,
  /** How many coloured pencils and watercolour washes there are (CSS `--pencil-n`, `--wash-n`). */
  pencils: 2,
  washes: 5,
  faces: { reading: "Fraunces", hand: "Shadows Into Light", stamp: "Barlow Condensed" },
} as const;

/** The screens that are still drawings of what is to be built, on the demo archive. */
export const SCREENS = {
  sketch: "Sketch in progress",
  search: "Search results",
  places: "Places map",
  almanac: "A year book",
  lock: "Lock screen",
  drawing: "A drawing, as kept and drawn",
  pad: "The pad a sketch is drawn on",
  life: "The almanac: a life",
  yearbook: "The almanac: a year book, as built",
  constellation: "The constellation, as built",
  type: "Type specimen",
} as const;

export type Screen = keyof typeof SCREENS;

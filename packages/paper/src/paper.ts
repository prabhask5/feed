// Paper stocks and ink textures as pixels. These are baked into image files by `pnpm bake`
// and never computed in the browser. Each is seamless: its right edge meets its left, and
// its bottom meets its top.
import { rng, type Rng } from "@feed/shared/rng";

export interface Pixels {
  width: number;
  height: number;
  /** RGBA, one byte per channel. */
  data: Uint8Array;
}

/** The size of a paper tile in CSS pixels. Every pattern below repeats within it. */
export const TILE = 240;

type Rgb = readonly [number, number, number];

interface Stock {
  day: Rgb;
  night: Rgb;
  /** Slow unevenness of the sheet, and its fine tooth, as shares of full brightness. */
  mottle: number;
  tooth: number;
  /** Fibres per tile, and how strongly they show. */
  fibres: number;
  fibre: number;
  pattern?: { kind: "dots" | "lines" | "graph"; day: Rgb; night: Rgb; strength: number };
}

export const STOCKS = {
  plain: {
    day: [246, 241, 228],
    night: [22, 19, 16],
    mottle: 0.012,
    tooth: 0.016,
    fibres: 70,
    fibre: 0.03,
  },
  "dot-grid": {
    day: [244, 238, 222],
    night: [23, 21, 18],
    mottle: 0.012,
    tooth: 0.014,
    fibres: 60,
    fibre: 0.028,
    pattern: { kind: "dots", day: [150, 140, 120], night: [92, 86, 74], strength: 0.75 },
  },
  lined: {
    day: [248, 244, 232],
    night: [24, 23, 21],
    mottle: 0.01,
    tooth: 0.012,
    fibres: 40,
    fibre: 0.02,
    pattern: { kind: "lines", day: [128, 160, 196], night: [60, 78, 98], strength: 0.55 },
  },
  graph: {
    day: [243, 242, 230],
    night: [21, 23, 21],
    mottle: 0.01,
    tooth: 0.012,
    fibres: 40,
    fibre: 0.02,
    pattern: { kind: "graph", day: [120, 172, 150], night: [44, 70, 60], strength: 0.42 },
  },
  kraft: {
    day: [199, 164, 120],
    night: [44, 35, 26],
    mottle: 0.03,
    tooth: 0.035,
    fibres: 380,
    fibre: 0.07,
  },
  "index-card": {
    day: [252, 248, 238],
    night: [28, 26, 23],
    mottle: 0.006,
    tooth: 0.008,
    fibres: 20,
    fibre: 0.012,
    pattern: { kind: "lines", day: [170, 190, 214], night: [56, 66, 80], strength: 0.5 },
  },
  watercolour: {
    day: [243, 239, 229],
    night: [25, 22, 19],
    mottle: 0.02,
    tooth: 0.045,
    fibres: 30,
    fibre: 0.02,
  },
  black: {
    day: [27, 24, 21],
    night: [15, 13, 11],
    mottle: 0.02,
    tooth: 0.03,
    fibres: 160,
    fibre: 0.05,
  },
} as const satisfies Record<string, Stock>;

export type StockName = keyof typeof STOCKS;
export type Theme = "day" | "night";

/** Smooth noise that repeats every `cells` cells across a tile of `size` pixels. */
function noise(size: number, cells: number, r: Rng): Float32Array {
  const lattice = Float32Array.from({ length: cells * cells }, () => r.next() * 2 - 1);
  const out = new Float32Array(size * size);
  const ease = (t: number) => t * t * (3 - 2 * t);
  for (let y = 0; y < size; y++) {
    const gy = (y / size) * cells;
    const y0 = Math.floor(gy);
    const ty = ease(gy - y0);
    for (let x = 0; x < size; x++) {
      const gx = (x / size) * cells;
      const x0 = Math.floor(gx);
      const tx = ease(gx - x0);
      const at = (cx: number, cy: number) => lattice[(cy % cells) * cells + (cx % cells)] as number;
      const top = at(x0, y0) * (1 - tx) + at(x0 + 1, y0) * tx;
      const bottom = at(x0, y0 + 1) * (1 - tx) + at(x0 + 1, y0 + 1) * tx;
      out[y * size + x] = top * (1 - ty) + bottom * ty;
    }
  }
  return out;
}

/** Adds soft-edged strokes, wrapping at the edges, to a field of brightness offsets. */
function fibres(
  field: Float32Array,
  size: number,
  count: number,
  strength: number,
  scale: number,
  r: Rng,
): void {
  for (let i = 0; i < count; i++) {
    let x = r.next() * size;
    let y = r.next() * size;
    let angle = r.next() * Math.PI * 2;
    const length = (4 + r.next() * 22) * scale;
    const tone = (r.next() < 0.6 ? -1 : 1) * strength * (0.4 + r.next() * 0.6);
    for (let step = 0; step < length; step++) {
      angle += (r.next() - 0.5) * 0.35;
      x += Math.cos(angle);
      y += Math.sin(angle);
      const px = ((Math.round(x) % size) + size) % size;
      const py = ((Math.round(y) % size) + size) % size;
      field[py * size + px] = (field[py * size + px] as number) + tone;
      const side = (((py + 1) % size) * size + px) as number;
      field[side] = (field[side] as number) + tone * 0.4;
    }
  }
}

/** One tile of a paper stock, `TILE × scale` pixels square. */
export function paperTile(name: StockName, theme: Theme, scale: number): Pixels {
  const stock: Stock = STOCKS[name];
  const size = TILE * scale;
  const r = rng(
    Object.keys(STOCKS).indexOf(name) * 1009 + (theme === "night" ? 7 : 3) + scale * 131,
  );
  const base = stock[theme];
  const dark = base[0] + base[1] + base[2] < 300;

  const slow = noise(size, 4, r);
  const mid = noise(size, 24, r);
  const fine = noise(size, 120, r);
  const field = new Float32Array(size * size);
  // On dark paper the same unevenness has to be gentler to look the same.
  const depth = dark ? 0.9 : 1;
  for (let i = 0; i < field.length; i++) {
    field[i] =
      ((slow[i] as number) * stock.mottle +
        (mid[i] as number) * stock.mottle * 0.6 +
        (fine[i] as number) * stock.tooth +
        (r.next() - 0.5) * stock.tooth * 0.8) *
      depth;
  }
  fibres(field, size, stock.fibres, stock.fibre * depth, scale, r);

  // The printed pattern: how strongly each pixel takes the pattern's colour, 0 to 1.
  const printed = new Float32Array(size * size);
  const pattern = stock.pattern;
  if (pattern) {
    const cover = (distance: number, half: number) =>
      Math.max(0, Math.min(1, half + 0.5 - distance));
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const u = (x + 0.5) / scale;
        const v = (y + 0.5) / scale;
        let ink: number;
        if (pattern.kind === "dots") {
          const dx = ((u + 12) % 24) - 12;
          const dy = ((v + 12) % 24) - 12;
          ink = cover(Math.hypot(dx, dy) * scale, 0.75 * scale);
        } else if (pattern.kind === "lines") {
          ink = cover(Math.abs((v % 24) - 23.25) * scale, 0.4 * scale);
        } else {
          const near = (t: number, every: number) =>
            Math.abs(((t + every / 2) % every) - every / 2);
          const thin = Math.max(
            cover(near(u, 16) * scale, 0.3 * scale),
            cover(near(v, 16) * scale, 0.3 * scale),
          );
          const bold = Math.max(
            cover(near(u, 80) * scale, 0.55 * scale),
            cover(near(v, 80) * scale, 0.55 * scale),
          );
          ink = Math.max(thin * 0.6, bold);
        }
        // Printing is never perfectly even.
        printed[y * size + x] =
          ink * pattern.strength * (0.82 + (mid[y * size + x] as number) * 0.18);
      }
    }
  }

  const data = new Uint8Array(size * size * 4);
  const tint = pattern ? pattern[theme] : base;
  for (let i = 0; i < field.length; i++) {
    const light = 1 + (field[i] as number);
    const p = printed[i] as number;
    for (let c = 0; c < 3; c++) {
      const paper = (base[c] as number) * light;
      data[i * 4 + c] = Math.max(
        0,
        Math.min(255, Math.round(paper + ((tint[c] as number) - paper) * p)),
      );
    }
    data[i * 4 + 3] = 255;
  }
  return { width: size, height: size, data };
}

function mask(width: number, height: number, alpha: (x: number, y: number) => number): Pixels {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = 0;
      data[i + 3] = Math.max(0, Math.min(255, Math.round(alpha(x, y) * 255)));
    }
  }
  return { width, height, data };
}

/** The uneven ink of a rubber stamp: mostly solid, starved in patches, speckled. Seamless. */
export function inkMask(variant: number, scale: number): Pixels {
  const size = 128 * scale;
  const r = rng(4001 + variant * 53 + scale);
  const patches = noise(size, 3, r);
  const blotches = noise(size, 14, r);
  const grain = noise(size, 64, r);
  return mask(size, size, (x, y) => {
    const i = y * size + x;
    const body = 0.93 + (patches[i] as number) * 0.16 + (blotches[i] as number) * 0.14;
    const speck = (grain[i] as number) > 0.5 ? 0.5 : 1;
    return body * speck * (0.9 + r.next() * 0.1);
  });
}

/** The grain of graphite on paper: for pencil shading. Seamless. */
export function grainMask(scale: number): Pixels {
  const size = 128 * scale;
  const r = rng(5003 + scale);
  const tooth = noise(size, 64, r);
  const drift = noise(size, 6, r);
  return mask(size, size, (x, y) => {
    const i = y * size + x;
    return (
      0.62 + (tooth[i] as number) * 0.5 + (drift[i] as number) * 0.12 + (r.next() - 0.5) * 0.25
    );
  });
}

/** One swipe of a highlighter, to be stretched over a word: streaky, with ragged ends. */
export function markerMask(scale: number): Pixels {
  const width = 192 * scale;
  const height = 32 * scale;
  const r = rng(6007 + scale);
  const streaks = Float32Array.from({ length: height }, () => 0.78 + r.next() * 0.22);
  const ragLeft = Float32Array.from({ length: height }, () => (2 + r.next() * 5) * scale);
  const ragRight = Float32Array.from({ length: height }, () => (2 + r.next() * 7) * scale);
  return mask(width, height, (x, y) => {
    const edge = Math.min(1, y / (2.5 * scale), (height - 1 - y) / (2.5 * scale));
    const ends = Math.min(
      1,
      (x - (ragLeft[y] as number)) / scale,
      (width - x - (ragRight[y] as number)) / scale,
    );
    return (
      Math.max(0, edge) * Math.max(0, ends) * (streaks[y] as number) * (0.92 + r.next() * 0.08)
    );
  });
}

/** A watercolour wash: a soft patch that pools darker at its edge. Not seamless. */
export function washMask(variant: number, scale: number): Pixels {
  const width = 240 * scale;
  const height = 120 * scale;
  const r = rng(7001 + variant * 97 + scale);
  const size = Math.max(width, height);
  const shape = noise(size, 5, r);
  const bloom = noise(size, 18, r);
  const grain = noise(size, 90, r);
  return mask(width, height, (x, y) => {
    const i = y * size + x;
    const dx = (x / width - 0.5) * 2;
    const dy = (y / height - 0.5) * 2;
    // Distance from the centre, pushed in and out by the noise, so the patch has a wandering edge.
    const reach = Math.hypot(dx, dy * 1.05) + (shape[i] as number) * 0.32;
    if (reach > 0.86) return Math.max(0, 1 - (reach - 0.86) / 0.035) * 0.5;
    const pool = Math.max(0, 1 - (0.86 - reach) / 0.09);
    return 0.34 + pool * 0.3 + (bloom[i] as number) * 0.12 + (grain[i] as number) * 0.05;
  });
}

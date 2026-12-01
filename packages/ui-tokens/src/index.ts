// Design tokens: the colours of paper and inks by day and by night, the type and the motion.
// `tokens.json` is the source; `pnpm tokens` writes them as CSS variables into css/tokens.css.
import tokens from "../tokens.json" with { type: "json" };

export type Theme = "day" | "night";
export { tokens };

const themed = (theme: Theme): string[] => [
  ...Object.entries(tokens.color).map(([name, value]) => `--${name}: ${value[theme]};`),
  ...Object.entries(tokens.stocks).flatMap(([name, colour]) => {
    // The black stock is one sheet, baked once.
    const baked = name === "black" ? "night" : theme;
    const tile = (scale: number) => `url("/art/paper/${name}-${baked}@${scale}x.webp") ${scale}x`;
    return [
      `--paper-${name}: ${colour[theme]};`,
      `--tile-${name}: image-set(${tile(1)}, ${tile(2)});`,
    ];
  }),
  `--paper-page: var(--paper-${tokens.page[theme]});`,
  `--tile-page: var(--tile-${tokens.page[theme]});`,
];

const block = (selector: string, lines: string[], indent = ""): string =>
  `${indent}${selector} {\n${lines.map((line) => `${indent}  ${line}`).join("\n")}\n${indent}}`;

/**
 * The text of css/tokens.css. Day is the default; night follows the system setting unless an
 * element says `data-theme="day"`, and `data-theme="night"` forces it anywhere.
 */
export function renderTokens(): string {
  const fixed = [
    ...Object.entries(tokens.font).map(([name, value]) => `--font-${name}: ${value};`),
    ...Object.entries(tokens.type).map(([name, value]) => `--${name}: ${value};`),
    ...Object.entries(tokens.motion).map(([name, value]) => `--motion-${name}: ${value};`),
  ];
  return [
    "/* Generated from tokens.json by `pnpm tokens`. Do not edit by hand. */",
    block(":root", fixed),
    block(':root,\n[data-theme="day"]', [...themed("day"), "color-scheme: light;"]),
    `@media (prefers-color-scheme: dark) {\n${block(':root:not([data-theme="day"])', [...themed("night"), "color-scheme: dark;"], "  ")}\n}`,
    block('[data-theme="night"]', [...themed("night"), "color-scheme: dark;"]),
    "",
  ].join("\n");
}

/** How far apart two colours are in brightness, as WCAG measures it: 1 to 21. */
export function contrast(a: string, b: string): number {
  const luminance = (hex: string) => {
    const channel = (i: number) => {
      const v = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(0) + 0.7152 * channel(1) + 0.0722 * channel(2);
  };
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

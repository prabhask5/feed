// The iPhone and iPad screens a launch image is made for: width and height in points, and
// the pixel density. iOS shows a launch image only when one matches the device exactly.
export const SCREENS: readonly (readonly [width: number, height: number, density: number])[] = [
  [320, 568, 2],
  [375, 667, 2],
  [414, 736, 3],
  [375, 812, 3],
  [414, 896, 2],
  [414, 896, 3],
  [390, 844, 3],
  [428, 926, 3],
  [393, 852, 3],
  [430, 932, 3],
  [402, 874, 3],
  [440, 956, 3],
  [768, 1024, 2],
  [820, 1180, 2],
  [834, 1194, 2],
  [1024, 1366, 2],
];

export const THEMES = ["day", "night"] as const;

export const splashFile = (width: number, height: number, density: number, theme: string): string =>
  `/splash/${width}x${height}@${density}x-${theme}.png`;

/** The media query that picks a launch image: this screen, upright, in this theme. */
export const splashMedia = (
  width: number,
  height: number,
  density: number,
  theme: string,
): string =>
  `(device-width: ${width}px) and (device-height: ${height}px) and (-webkit-device-pixel-ratio: ${density}) and (orientation: portrait) and (prefers-color-scheme: ${theme === "night" ? "dark" : "light"})`;

// A picture that changes gets another name: a browser keeps what it has under the old one.
/** The night drawing on black. A launcher may cut a circle out of the last. */
export const ICONS = [
  { file: "/icons/edition-192.png", size: 192, purpose: "any" },
  { file: "/icons/edition-512.png", size: 512, purpose: "any" },
  { file: "/icons/edition-maskable-512.png", size: 512, purpose: "maskable" },
] as const;
/** The same on an iPhone's Home Screen. */
export const HOME_ICON = "/icons/edition-home-180.png";
/** In a browser's tab: the drawing alone. */
export const tabIcon = (theme: (typeof THEMES)[number]) => `/icons/edition-tab-${theme}.png`;
export const tabMedia = (theme: (typeof THEMES)[number]) =>
  `(prefers-color-scheme: ${theme === "night" ? "dark" : "light"})`;

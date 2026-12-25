// A story that has been corrected. It is a movement of the story's own, and comes with it.
import { move } from "./motion.ts";

/** What has changed on a sheet is printed over what was there. `change` puts it there. */
export async function correct(sheet: HTMLElement, change: () => void): Promise<void> {
  change();
  await Promise.all([
    move(
      sheet.querySelector("[data-headline]") as Element,
      [{ clipPath: "inset(0px 0px 100% 0px)" }, { clipPath: "inset(0px 0px 0px 0px)" }],
      260,
      "steady",
    ),
    ...[...sheet.querySelectorAll("[data-corrected]")].map((line) =>
      move(
        line,
        [
          { opacity: 0, transform: "translateY(8px)" },
          { opacity: 1, transform: "none" },
        ],
        240,
        "out",
        240,
      ),
    ),
  ]);
}

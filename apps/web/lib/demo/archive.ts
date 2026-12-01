// The demo archive in the browser: generated on demand, a day at a time, and never held whole.
import { type Thought } from "@feed/shared";
import { archive, archiveStart, generateDay, type ArchiveSpec } from "@feed/shared/seed";
import { dateOfDay, dayNumber } from "@feed/shared/time";

export interface Page {
  date: string;
  /** Newest first. */
  thoughts: Thought[];
}

/** The device's calendar date, as YYYY-MM-DD. */
export function today(): string {
  const now = new Date();
  const two = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

export const demoArchive = (end: string = today()): ArchiveSpec => archive("demo", end);

/** Lets the browser paint and take input before the next piece of work. */
export const nextTask = () => new Promise<void>((resolve) => setTimeout(resolve));

export function pageOf(spec: ArchiveSpec, date: string): Page {
  return { date, thoughts: generateDay(spec, date).reverse() };
}

/**
 * Visits every day from `from` back to `to` (both YYYY-MM-DD, newest first), some months per
 * task (about ten milliseconds of work) so the main thread is never held. Stops when
 * `wanted` says so.
 */
export async function scan(
  spec: ArchiveSpec,
  from: string,
  to: string,
  visit: (page: Page) => void,
  wanted: () => boolean,
  perTask = 90,
): Promise<boolean> {
  const first = Math.max(dayNumber(to), dayNumber(archiveStart(spec)));
  let inTask = 0;
  for (let day = Math.min(dayNumber(from), dayNumber(spec.end)); day >= first; day--) {
    if (inTask++ >= perTask) {
      await nextTask();
      if (!wanted()) return false;
      inTask = 0;
    }
    const page = pageOf(spec, dateOfDay(day));
    if (page.thoughts.length > 0) visit(page);
  }
  return true;
}

/** The thought with an id. Its UUIDv7 says when it was written, which is where to look. */
export function findThought(spec: ArchiveSpec, id: string): Thought | undefined {
  const written = parseInt(id.replace(/-/g, "").slice(0, 12), 16);
  const day = Math.floor(written / 86_400_000);
  for (const d of [day, day - 1, day + 1]) {
    const found = generateDay(spec, dateOfDay(d)).find((t) => t.id === id);
    if (found) return found;
  }
  return undefined;
}

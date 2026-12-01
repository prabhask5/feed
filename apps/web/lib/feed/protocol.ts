// What the page and the feed worker say to each other.
import { type Thought } from "@feed/shared";
import { type ArchiveName } from "@feed/shared/seed";
import { type Rows } from "./rows.ts";

export interface YearFacts {
  year: number;
  thoughts: number;
  first?: Thought;
  last?: Thought;
  places: string[];
}

/** Where the feed's thoughts come from: the invented archive of the demo, or the device's own store. */
export type FeedSource = { kind: "demo"; archive: ArchiveName; end: string } | { kind: "journal" };

export type ToWorker =
  | { type: "open"; source: FeedSource; width: number }
  | { type: "width"; width: number }
  | { type: "year"; year: number };

export type FromWorker =
  /**
   * The rows of the whole feed. Sent again whenever the journal changes, then with the days
   * whose thoughts changed (null: too many to say), so that the page can keep what it knows
   * of the others.
   */
  | {
      type: "rows";
      rows: Rows;
      pinned: Thought[];
      changed?: number[] | null;
      edition: number;
    }
  /** Better heights for the rows from `from` on, for a page `width` wide. */
  | { type: "heights"; from: number; heights: Float32Array; width: number; edition: number }
  | { type: "year"; facts: YearFacts };

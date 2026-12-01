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

export type ToWorker =
  | { type: "open"; archive: ArchiveName; end: string; width: number }
  | { type: "width"; width: number }
  | { type: "year"; year: number };

export type FromWorker =
  | { type: "rows"; rows: Rows; pinned: Thought[] }
  /** Better heights for the rows from `from` on, for a page `width` wide. */
  | { type: "heights"; from: number; heights: Float32Array; width: number }
  | { type: "year"; facts: YearFacts };

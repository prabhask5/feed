// What has been drawn, and the way back (spec 09). Each state of the sheet is the list of
// its strokes; a change makes a new list and leaves the old ones as they were, so undoing
// is going back to a list that is still there.
import type { Stroke } from "./model.ts";

export class History {
  private past: Stroke[][] = [];
  private future: Stroke[][] = [];
  private now: Stroke[];

  constructor(strokes: Stroke[] = []) {
    this.now = strokes;
  }

  get strokes(): Stroke[] {
    return this.now;
  }
  get canUndo(): boolean {
    return this.past.length > 0;
  }
  get canRedo(): boolean {
    return this.future.length > 0;
  }

  /** The sheet as it now is. What was undone before this can no longer be redone. */
  commit(strokes: Stroke[]): void {
    if (strokes === this.now) return;
    this.past.push(this.now);
    // A long drawing is not a reason to keep every step of it for ever.
    if (this.past.length > 200) this.past.shift();
    this.now = strokes;
    this.future = [];
  }

  add(stroke: Stroke): void {
    this.commit([...this.now, stroke]);
  }

  undo(): Stroke[] {
    const before = this.past.pop();
    if (before) {
      this.future.push(this.now);
      this.now = before;
    }
    return this.now;
  }

  redo(): Stroke[] {
    const after = this.future.pop();
    if (after) {
      this.past.push(this.now);
      this.now = after;
    }
    return this.now;
  }
}

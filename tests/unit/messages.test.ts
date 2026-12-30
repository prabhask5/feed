// What the app says by itself (spec 23): one at a time, and in which order.
import { describe, expect, it } from "vitest";
import { MESSAGES, queued, type SlipOf } from "../../apps/web/lib/edition/messages.ts";

const nothing = () => {};
const said = (...all: SlipOf[]) =>
  all.reduce<SlipOf[]>((slips, next) => queued(slips, next), []).map((each) => each.about);

describe("what the app says", () => {
  it("one that can be undone is said at once, one to answer waits its turn, how things are comes last", () => {
    const out = MESSAGES.signedOut(2, nothing);
    const [more, edition, thrown] = [
      MESSAGES.more(2, nothing),
      MESSAGES.edition(nothing),
      MESSAGES.thrownAway("a", nothing),
    ];
    expect(said(out)).toEqual(["signed out"]);
    expect(said(out, more)).toEqual(["more", "signed out"]);
    expect(said(out, more, edition)).toEqual(["more", "new edition", "signed out"]);
    expect(said(out, more, edition, thrown)).toEqual([
      "thrown away",
      "more",
      "new edition",
      "signed out",
    ]);
    expect(said(more, MESSAGES.server(nothing))).toEqual(["more", "signal"]);
  });

  it("a newer one about the same takes the place of the older", () => {
    const slips = [MESSAGES.more(1, nothing), MESSAGES.edition(nothing)].reduce<SlipOf[]>(
      (all, next) => queued(all, next),
      [],
    );
    const now = queued(slips, MESSAGES.more(2, nothing));
    expect(now.map((each) => each.text)).toEqual([
      "Two more from another device.",
      "A new edition is ready.",
    ]);
    expect(said(MESSAGES.lost(), MESSAGES.back(3))).toEqual(["signal"]);
  });

  it("counts what waits and what went", () => {
    expect(MESSAGES.signedOut(1, nothing).more).toBe("Sign in to send 1 thing.");
    expect(MESSAGES.signedOut(2, nothing).more).toBe("Sign in to send 2 things.");
    expect(MESSAGES.signedOut(0, nothing).more).toBe("Sign in to go on.");
    expect(MESSAGES.back(2).more).toBe("2 sent.");
    expect(MESSAGES.back(0).more).toBeUndefined();
    expect(MESSAGES.more(0, nothing).text).toBe("Changed on another device.");
  });

  it("stays four seconds, six when there is something to undo, and until it is answered otherwise", () => {
    expect(
      [MESSAGES.said("Copied."), MESSAGES.lost(), MESSAGES.back(1)].map((s) => s.stays),
    ).toEqual([4000, 4000, 4000]);
    expect(MESSAGES.thrownAway("a", nothing).stays).toBe(6000);
    for (const waits of [
      MESSAGES.more(1, nothing),
      MESSAGES.both(nothing, nothing),
      MESSAGES.refused(nothing),
      MESSAGES.edition(nothing),
      MESSAGES.home(),
      MESSAGES.server(nothing),
    ])
      expect(waits.stays).toBeUndefined();
  });
});

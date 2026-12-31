# 07 — A day's paper

The thoughts of a day are that day's newspaper. It is laid out by one function (`packages/shared/src/edition/paper.ts`), the same on every device, in the API and in the tests: nobody arranges anything.

## How a day is laid out

- **The head**: the name between two ears (that night's moon and the sky of the lead; "Late", "Night" or "Final" edition), and under it the date and the count in words.
- **The lead** is the newest thought, or the one the owner has made the lead. It stands under the day's picture (spec 23), as a headline sized by its length; past 180 letters its first sentence is the headline and the rest is its story.
- **On a phone the next six** are stories in two columns, each in the one with the most room, and **from the eighth thought on** they are in brief: a line each, with the time.
- **On a computer the page is filled before it scrolls.** There are three columns, and the lead stands over the first two. The picture spans the page and takes what height the stories leave. As the day fills, the picture gets lower, then the older thoughts shrink to a line, the oldest first, and then the head and the headline step down a size. Only a day that is too full for that scrolls.
- **A day with nothing** says so, with its own picture. Every picture is as wide as its page, and none is stretched: the scene goes on to both sides.
- **The paper before it** shows under the foot of this one, with its day and count. Pressed, it comes up.

Every story has its time and, when it is known, where: "6:15 pm, on the train". A thought that has not been sent yet has a small ring before its time.

What is gone to by a key or a press begins at its beginning, a paper as much as a story. A paper, or what else is gone back to, is as it was left: by the browser, or as the story or the page that lay on it closes.

## A story

Pressed, a story lifts out of the page and becomes a page of its own: all of its words, when it was printed, the moon and the sky, its length. From there:

- **Edit**: the words can be corrected where they stand: the page stays where it is, with the cursor at their end, or if that is out of sight at a word that is on the page, and what is written stays above the key. "Print the correction" keeps the version before (spec 04), and the story says that and when it was corrected, with a way to see the versions before. Nothing changed is no correction. One that Feed was closed on, or locked, goes on where it was when the story is opened again; one that was left is let go of.
- **Make it the lead**: a day has one lead. The one that leads is not asked.
- **Throw away**: the page tears, the paper closes over the gap, and a slip offers to undo it for six seconds, each time anew. It is kept for thirty days under Settings, "Thrown away", where it is brought back, or deleted for good by pressing twice.
- **A thought the server would not take** says so here, with the reason (over the words of a long one, or it would not be seen): it can be corrected and sent again, or copied. It is never dropped. Thrown away, it is not spoken of again.
- **Edited on two devices** (spec 06): both versions are kept, and the story says so. So it is when the other's words come while a correction is being written: it is made on the version that was read.
- **Thrown away on another device** while it is open here: it stays, a slip says so and can undo it, and a correction brings it back.

## What changes while it is read

Nothing on the page moves under whoever is reading it. When thoughts come from another device a slip says how many, and "Show" makes room for them. What the owner has just done is shown at once.

At midnight the day turns while Feed is open: what is on show for today becomes the new day's paper, in its colour, and yesterday's is the one before it.

## Acceptance criteria

- [x] The layouts for no thoughts, one, two to seven, and eight or more, and that no thought is ever left out of one. (`tests/unit/edition.test.ts`; `tests/e2e/paper.spec.ts`)
- [x] The lead is the newest or the chosen one, and a day never has two. (`tests/e2e/paper.spec.ts`; `tests/db/sync.test.ts`)
- [x] A story is read, corrected, compared with its earlier versions, made the lead, thrown away, taken back and deleted for good. (`tests/e2e/paper.spec.ts`; `tests/e2e/settings.spec.ts` "what was thrown away")
- [x] Days follow each other by swipe, by the arrows and by the paper underneath. (`tests/e2e/paper.spec.ts`)
- [x] Arrivals from elsewhere wait for "Show". (`tests/e2e/paper.spec.ts`; `tests/board/motions.spec.ts` "more arrives")
- [x] What another device does to the story that is open here is said, and nothing of either is lost. (`tests/e2e/looked-again.spec.ts`)
- [x] At midnight the page, what is behind it and the paper beside it are the new day's. (`tests/e2e/write.spec.ts` "at midnight the day turns")

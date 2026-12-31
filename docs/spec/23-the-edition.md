# 23 — The Edition

How Feed looks and moves. **The thoughts of a day are that day's newspaper**: the newest is its lead, set as a headline under a picture printed in dots, and the others are stories in columns. It is matte, pastel and quiet, with one ink to a paper, and it is made to be written in without a second thought.

## Papers

Each day of the week has a paper and an ink of its own. By night the paper goes dark and the day's pastel becomes the ink.

| Day       | Paper     | Ink       | Paper, by night | Ink, by night |
| --------- | --------- | --------- | --------------- | ------------- |
| Sunday    | `#e9e7e4` | `#2b4596` | `#1d1c1f`       | `#a9bbf7`     |
| Monday    | `#c6d6e4` | `#96301f` | `#1a2028`       | `#f0a795`     |
| Tuesday   | `#d3dfbf` | `#5a2f7a` | `#1e221a`       | `#cdabe8`     |
| Wednesday | `#f3c9bd` | `#2b4596` | `#221922`       | `#a9bbf7`     |
| Thursday  | `#f3e0a2` | `#1f5a56` | `#23201a`       | `#8fd3cc`     |
| Friday    | `#d9cde8` | `#7a2e1f` | `#201c27`       | `#f0a795`     |
| Saturday  | `#bfdfd6` | `#8a2a5b` | `#19221f`       | `#f0a6cb`     |

They are in `packages/ui-tokens/papers.json`, with what follows from them (what is read second, blind type, the crossword's squares) worked out in `src/papers.ts`. `pnpm tokens` writes a class for each, `.paper-0` (Sunday) to `.paper-6`, into `css/papers.css`. A colour is a `light-dark()`, so a sheet follows the theme of the element it is in, and one can be by night on a page that is by day.

## Type

| Use                                    | Face           | Size                                                                                                  |
| -------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------- |
| The name                               | Grenze Gotisch | 86 px                                                                                                 |
| Headlines, titles, what is written     | Gloock         | By length: 52 px up to 24 letters, 42 up to 62, 34 up to 100, 28 up to 180, and 23 while still longer |
| Stories                                | STIX Two Text  | 18 on 23                                                                                              |
| Everything that is pressed, and labels | Libre Franklin | Never under 13 px                                                                                     |

A thought of more than 180 letters has its first sentence as its headline, if that has 12 to 140 letters, and the rest as its story. If not, all of it is story.

Each paragraph the owner writes is set in its own direction: Hebrew and Arabic from the right. On a screen narrower than 360 px (the smallest iPhones, or one with its display enlarged) titles and keys are a little smaller, and a line that is too long for its page takes two; no words are left out.

## The picture

A day's picture is dots of the day's ink. It follows from the lead thought: its hour (sun or moon, and where), the moon's phase that night, the weather, and one of five kinds of ground (roofs, towers, a train, a shop, trees) for the kind of place. The same thought always gets the same picture.

**A page with nothing on it has a picture of its own**, and never the dotted one, which is earned by writing: a newsstand with one blank sheet and a cat asleep on the counter (no thoughts today), a rack of empty pigeonholes (no papers), a tail sticking out from under a newspaper (nothing found), and paw prints across an empty crossword (fewer than ten thoughts on the back page).

## Motion

**Paper moves between places, and ink is what arrives.** A screen one goes to is a sheet that unfolds, turns over, or comes from the left and covers the one that is there, which stays where it is and dims. What has to be read first is already on the page as blind type, pressed into the paper without ink, and a roller prints it.

| Movement                                   | ms        | Curve             |
| ------------------------------------------ | --------- | ----------------- |
| Feed opens                                 | 2600      | drawn by the time |
| A headline changes size                    | 200       | quick, then soft  |
| Print it: roller, then flight              | 250 + 430 | steady, then ease |
| A story opens; closes                      | 420; 340  | ease in and out   |
| A paper unfolds; folds away                | 560; 520  | ease in and out   |
| The paper turns over to its back page      | 640       | ease in and out   |
| The paper before it comes up               | 480       | ease in and out   |
| A page covers another                      | 520       | settles           |
| A message rises; sinks away                | 380; 180  | past it; falls    |
| It folds up into the sign for no signal    | 360       | ease              |
| A light around what has changed            | 1900      | out               |
| Squares turn over to the next thing asked  | 130 + 170 | let go, then soft |
| A line of a list is printed over its shape | 280       | ease in and out   |
| A blank sheet comes up                     | 380       | quick, then soft  |
| A page is printed; the crossword is inked  | 480; 520  | steady            |
| A page is torn; the stories close over it  | 560; 460  | let go; ease      |
| A correction is printed over the words     | 260       | steady            |
| Night spreads from the moon                | 620       | ease in and out   |
| The rotary press lets a paper go; it falls | 260; 300  | let go            |

The times are in one place, `TIMES` in `packages/press/src/motion.ts`.

- **Writing never waits.** The next blank page is there the moment a thought is printed; the last sheet flies off over it.
- **No spinner anywhere.** What takes time to read shows its own shape, pressed into the paper, so nothing jumps when the words come.
- **Under 120 ms, nothing shows.** Most reads are from the device.
- **No wait is silent.** What asks the server has ink running along its foot until it is answered, as the rule has for a thought that is sent: a key, the squares of a passcode, a field that is looked at, a list that is opened (`lib/edition/waits.ts`). A line that is being taken away is struck through meanwhile. A second press is not a second question. What comes to nothing says so, and can be pressed again. Without movement the line stands still.
- **The answer is not held back.** When it is there the roller is at the top within 170 ms, and a line can be read as soon as the roller has left it.
- **A second press wins.** What is pressed during a movement finishes that movement at once and starts the next.
- **Only `transform`, `opacity` and `clip-path` move.** The picture and the crossword are the two exceptions: each is drawn on its own canvas, for under 0.6 s.
- **With `prefers-reduced-motion`** the pages change at once: no roller, no press.
- **Only the cat moves by itself**, and the sheet in the draught, on a page with nothing on it; and, the first time on a device, the press that brings the papers in.

A second press within a third of a second, at the place of the first, is for what was pressed first. Where another key is by then, it does nothing.

## Before there is a page, and where there is none

- **Feed opens** when it is started from its icon or in a new tab: the icon's two sheets lie on the paper of the day, a roller rules the upper one, its F comes up in dots and is struck like type, and its ink opens onto the blank page. (It is the drawing for the night on dark paper, and the one for the day on any other.) It is drawn over that page, by a worker, and the page has the cursor from the first moment: a key ends it and is written, and so does a touch. Nothing opens for a page that is loaded again, come back to or led to by a link, nor with `prefers-reduced-motion`. (`packages/press/src/opening.ts`, `apps/web/lib/edition/opening.ts`)
- **The whole app on its way** to a page that is not the blank one shows nothing for 700 ms, then a cat that watches papers go by, 640 px wide at most, until the app is there. The blank page needs nothing of the app and never waits. A part that takes time to read shows its own shape, as ever.
- **An address of nothing** is answered by a cat that looks through a hole in a paper: _That page was never printed. The address may be an old one._, and _To the front page_. An address of the API that is none is answered `404`, in the API's own words.
- **A page that breaks** takes only itself with it. In its place a bottle of ink has fallen over: _Somebody spilled the ink. This page broke. What you wrote is kept._, with _Try again_, which reads it again, and _Reload_. The other sheets go on, and the blank page with what is on it. What went wrong is in the browser's console. (`components/edition/trouble.tsx`)

## How it is made

- `packages/press` has no React in it. `Stage` owns the sheets (which one is on show) and every way between them. What flies is always a copy, in a layer of its own, and the sheet itself is there, whole, when the copy is gone; a movement that is cut short is never half way.
- `Stage.read(sheet, ready)` is the only loading state. The page is laid out by something of its own shape until `ready` changes it for the real words. Anyone who asks for another sheet meanwhile is not kept.
- The sheets are in `apps/web/components/edition`, and `app.tsx` there says which movement leads from which to which. All of it is one page (spec 02).
- Every movement, every kind of page and every message is in a journey of the demo, and nowhere by itself (spec 18).
- **Settings** are one list: the switches in it, and a page for each thing that needs more. On a computer a page is 640 px wide. **API tokens** has a page of its own, where a new token stands once beside the address, each with a key that copies it. **About** says which version runs, and leads to the API's description and to the source.
- **What the app says by itself** is one build in all of the owner's apps: a box over the keys on a phone, 420 px in the middle of the paper on a computer, with a key when there is something to do. It says something for four seconds, and six with _Undo_, while a thin line runs out; one that has to be answered stays, and can be put away. One at a time: what can be undone comes first, then what there is to answer, and last how things are (signed out, a server away). Nothing on the page moves for it. The words are in `lib/edition/messages.ts`.
- **What cannot be undone is asked first**, in a window that comes up from the foot of a phone and stands in the middle on a computer: the question, a line about what happens, a red key with the action's own verb, and _Stay_. Escape and a touch beside it stay, too. So it is for signing out a device, here and everywhere, stopping a token, removing a passkey, forgetting where a place is, and deleting for good. What can be undone does not ask: it is done, and _Undo_ is offered.
- The design it was made from is a working prototype, kept in `tests/board/approved` and compared with the app (spec 19). The owner approved it on 24 December 2026, and after the first days of use, the same day, the changes to it: pages that cover, a paper that fills, full-width pictures, slips beside the keys, lists that arrive, the coupon, and the passcode on its own squares. On 27 December 2026 he approved the parts that Feed shares with his other apps; the prototype has those from then on, drawn as they were approved (the passcode's page and its stand, the list of the settings, the devices, the tokens, the window that asks, what the app says by itself, an address of nothing and a page that broke).

## Acceptance criteria

- [x] The opening leaves the cursor and every key to the page, ends in time by itself, and is seen only when Feed is started. (`tests/e2e/opening.spec.ts`)
- [x] While the whole app is on its way there is a picture, and none when it is quick. (`tests/e2e/opening.spec.ts`)
- [x] An address of nothing says so and leads back; one of the API is answered as the API answers. (`tests/e2e/trouble.spec.ts`)
- [x] A page that breaks, while it is read or while it is drawn, takes only itself with it and can be tried again. (`tests/e2e/trouble.spec.ts`)
- [x] Everything that is read meets WCAG AA on all seven papers, by day and by night. (`tests/unit/press.test.ts`)
- [x] On a screen of 320 px nothing on a line runs into what is beside it, and no words are outside the margins. (`tests/e2e/paper.spec.ts` "on the narrowest phone")
- [x] What is written from the right is set from the right. (`tests/e2e/paper.spec.ts` "what is written from the right")
- [x] A headline's size and its split into headline and story follow from the text alone, and no text is lost in the split. (`tests/unit/press.test.ts`)
- [x] A picture is the same every time for the same thought, and differs with the hour, the moon, the weather and the place. (`tests/unit/press.test.ts`)
- [x] No live filter, and nothing that moves makes the browser lay out the page. (`tests/unit/art-rules.test.ts`, `tests/unit/press.test.ts`)
- [x] Every movement plays to its end in every browser and leaves nothing behind. (`tests/e2e/press.spec.ts` "each movement ends where it should")
- [x] What is pressed during a movement does not wait for it. (`tests/e2e/press.spec.ts` "what is pressed during a movement")
- [x] Nothing moves with reduced motion. (`tests/e2e/press.spec.ts` "with reduced motion")
- [x] The look is held to the approved design: every screen and movement is compared with it, on a phone and a computer, by day and by night. (`tests/board/screens.spec.ts`, `tests/board/motions.spec.ts`)

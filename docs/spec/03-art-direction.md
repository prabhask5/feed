# 03 — Art direction and design system

The look of Feed is its most important feature after its speed. The owner should open it and feel they are holding a sketchbook someone made by hand for them. This section sets the direction, the toolkit every picture is made with, the rules that keep the art fast, and the process by which the owner approves the look.

The journal is moving from this look to The Edition ([spec 23](23-the-edition.md)), a screen at a time. This section holds for every screen that has not moved.

## The idea

**A lifetime sketchbook.** Each day is a page. Each thought is a scrap of paper pinned, taped or clipped to that page and stamped with its moment and place. Around the thoughts live the things that collect in a sketchbook over the years: margin doodles, pencil underlines, coffee rings, pressed corners, a ribbon bookmark, little drawings of the moon that night. Years open with a hand-lettered title page. Nothing looks like a web app's card, chip, toggle or shadow.

Inspirations: artists' sketchbooks and field journals, Moleskine and Midori notebooks, travel journals with ticket stubs and rubber stamps, architects' pencil sketches with hatching, letterpress and postmarks, washi tape, index cards, graph and dot-grid paper, bookbinding (endpapers, headbands, ribbon markers), the hand-drawn feel of Paper by FiftyThree and of Excalidraw's strokes, done with the restraint of a good book designer.

**Readable where you read, artistic where you look.** The thought text itself is always set in a calm, highly legible face at a comfortable size on clean paper. The craft lives in the scraps, the stamps, the lettering of dates and years, the dividers, the margins, the transitions and the tools. A thought from 2031 must be as easy to read as a novel.

## The look: an artist's sketchbook

Heavy, toothy off-white paper; charcoal and graphite; loose watercolour washes as accents; gestural hand lettering. It is expressive and painterly, and the text stays calm inside it.

- **The page** is the watercolour stock. Thoughts are written straight onto it, not onto separate scraps: each begins with a short charcoal mark in the margin, carries its stamp beneath the text, and now and then (one thought in three, by the hash of its id) has a charcoal doodle beside it.
- **A day** opens with its date in the hand face over a watercolour wash, one of five colours chosen by the hash of the date, with that night's moon beside it, a charcoal rule beneath, and the postmark of the day's main place above.
- **Stamps** are rectangles in a condensed grotesque, inked unevenly through a baked mask; postmarks are circles with cancellation lines; places elsewhere may be tickets.
- **Year numerals** are drawn with a broad, loose pen (weight 15, looseness 2 in the toolkit's units).
- **Controls** are charcoal: keys are hand-drawn circles, the Stamp button is an inked frame, focus is a red-pencil ring. A text field shows its caret instead of a ring.
- **On a desk** (wide screens) the page lies on a dark desk with the tool tray beside it; on a phone the tray is a slim strip at the bottom.

The design is on screen at `/design`: every screen on the demo archive, and a specimen of every toolkit primitive by day and by night.

## Night

Night is not grey-on-dark UI. It is a **black-paper sketchbook**: deep warm black stock, white gel pen and chalky pastel pencils, stamps in silver or white ink. It follows the system setting, with a manual override in Settings. Every baked asset and every ink colour has a night value; sketches are re-coloured by palette mapping, not inverted.

## Type

Three roles, all self-hosted in `apps/web/public/fonts` (`woff2`, cut down by `pnpm fonts` to the characters Feed sets, `font-display: swap`, preloaded with the page):

| Role        | Use                                                | Face                                              |
| ----------- | -------------------------------------------------- | ------------------------------------------------- |
| **Reading** | Thought text, long reading                         | Fraunces                                          |
| **Hand**    | Dates, years, headings, margin notes, empty states | Shadows Into Light                                |
| **Stamp**   | Date/time/place stamps, labels                     | Barlow Condensed, inked through the stamp texture |

Numerals in statistics are tabular. Hand lettering for the large year titles is **drawn, not typed**: each year's numerals are composed from the toolkit's sketchy strokes, so 2027 and 2072 look hand made and differ slightly from each other.

## The art toolkit (`packages/paper`)

Every picture in the app is made with this toolkit, so all of them share one hand. Each function is pure and seeded: the same input and seed always give the same output, so art is stable between visits and can be cached forever.

- **Sketchy stroke**: turns a clean path (line, rectangle, ellipse, polyline, text outline) into one or more pencil-like passes: slight wobble, overshoot at corners, varying pressure (width), occasional double strokes. Output is SVG path data. Parameters: roughness, bowing, passes, pressure curve, tool (pencil, ink, marker, chalk).
- **Fills**: hatching, cross-hatching, scribble fill, stipple, watercolour wash (baked), each clipped to a shape.
- **Paper**: stocks (dot grid, lined, graph, plain, kraft, index card, watercolour, black) as **baked tiles** (WebP, ≤ 30 KB each, seamless, 240 CSS pixels square, at 1× and 2×; a 3× screen uses the 2× tile, since grain finer than that cannot be seen), with fibre and tooth; torn edges as a `clip-path` polygon computed once per seed, in percentages plus pixels so that it fits any size.
- **Attachments**: washi tape (patterns baked), paper clips, pins, photo corners, staples; the choice per thought is a hash of its id, so a thought always wears the same one.
- **Stamps**: date, time and place stamps with ink texture (baked masks), slight rotation and offset, uneven inking; postmark circles for places; a few stamp shapes (rectangle, circle, ticket).
- **Ornaments**: margin doodles (a library of 60+ small motifs drawn with the toolkit: leaves, stars, arrows, swirls, coffee rings, little houses, clouds), dividers, flourishes, the ribbon bookmark, the year title page frame.
- **Sky sketches**: the moon in its real phase, sunrise/sunset tick marks, simple weather glyphs (sun, cloud, rain, snow, wind, fog) — drawn with the toolkit, used by spec 10.
- **Map sketching**: coastlines and borders (Natural Earth 1:110m and 1:50m, public domain) re-drawn as pencil lines, baked per zoom tier into tiles; places as hand-drawn pins (spec 11).
- **Charts**: bars as hatched pencil columns, lines as ink strokes, heatmaps as graphite density, radial clocks drawn on paper (spec 12).

## Keeping the art fast

Pillar 1 outranks pillar 2. The art must be designed for the frame budget, not optimised after. Allowed techniques by context:

| Context                                             | Allowed                                                                                                                                                | Not allowed                                                                                                                                                                                                 |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Anything visible during scroll or typing            | Baked image tiles; static SVG path data memoized by seed; CSS `transform`/`opacity` animation; `background-image` tiles; `mask-image` with baked masks | Live SVG filters (`feTurbulence`, `feDisplacementMap`, `feGaussianBlur`); `filter: blur()` or `backdrop-filter` over moving content; layout-affecting animation; per-frame JS drawing; box-shadow animation |
| One-off moments (the stamp, opening a year, riffle) | A short canvas or SVG animation, ≤ 600 ms, interruptible, after first paint                                                                            | Anything that blocks input or delays the next frame of scroll                                                                                                                                               |
| Off-screen / idle                                   | Generating and caching art for items about to appear                                                                                                   | Generating art for the whole archive up front                                                                                                                                                               |

- Geometry for a thought's decoration is generated when it enters the overscan of the virtual list, in the query worker or an idle callback, and kept in an LRU cache keyed by `(seed, variant, theme)`.
- The whole baked art set (all stocks, masks, tape, stamps, map tiles for the first zoom tier) is ≤ 600 KB and is precached by the service worker after first launch, never on the critical path; the critical path carries one paper tile and the three fonts' subsets.
- No art may change the height of a thought after it is first laid out (no layout shift); decorations are positioned within reserved space.

## Motion

- **The stamp**: on save, the stamp presses (scale 1.04 → 1, 180 ms), the ink appears with a slight spread, a light haptic tap, and the scrap settles onto the page with a tiny rotation. It never delays the next thought: the composer is ready again within 100 ms.
- **Writing in**: newly arrived thoughts from another device appear with a pencil-reveal of their underline, not of their text (text is always instantly readable).
- **Turning to a year**: the year title page slides up like a turned page; with reduced motion it fades.
- **Riffle**: the pages flick by (a pre-rendered sequence of page edges), landing on the random thought (spec 11).
- **Nothing loops.** No ambient animation runs while the owner reads or writes.
- With `prefers-reduced-motion`, every motion becomes a fade of ≤ 150 ms or nothing.

## Tokens and components

- `packages/ui-tokens/tokens.json` holds the colours of each paper stock and each ink by day and by night, the three faces, the reading size and line, and the motion durations. `pnpm tokens` writes them to `packages/ui-tokens/css/tokens.css`; a test fails on drift. Day is the default; night follows the system setting unless an element says `data-theme="day"`, and `data-theme="night"` forces it on any element. The paper of each stock is a token too (`--paper-<stock>`, `--tile-<stock>`), so a stock needs no rule of its own for the night.
- Components (`apps/web/components/ui`) are drawn, not styled: buttons are inked labels or stamped tags; toggles are a hand-drawn check box that gets a pencil tick; text fields are lines on the paper; sheets are a fresh sheet of paper sliding over the page; toasts are sticky notes.
- Icons are drawn with the toolkit (pencil, magnifier, compass, book, gear, eraser, pin, tape, map pin, moon). No icon font, no emoji as icons.
- Accessibility is not traded for art: WCAG AA contrast for all text and controls (graphite on paper included), 44×44 touch targets, full keyboard use, visible focus drawn as a pencil circle, screen-reader labels for every drawn control, Dynamic Type honoured by a rem-based ramp.

## The definition of the look

The **visual baselines** (Playwright, WebKit iPhone and Chromium desktop, fixed demo data, frozen clock, fonts loaded, both themes) are the definition of the look. Changing one is a design change with before and after images in the pull request.

Baked art is reproducible. `pnpm bake` writes `apps/web/public/art/` and a manifest holding two hashes per file: of the pixels the toolkit generated, which are the same on every machine, and of the encoded file. `pnpm bake:check` regenerates the pixels and compares both, without re-encoding, because an encoder may differ between processors.

## The interface: clean where you touch, sketchbook where you look

The paper, the pencil and the paint are what the journal is made of and what is behind everything. What the owner presses is plain and familiar, in the manner of Apple's own apps, and takes its colours from the sketchbook.

- **A bar of tools.** Write, search, explore, almanac, settings: each a drawing from the toolkit with its name in plain letters. On a phone it is a floating strip at the foot of the page (64 points high, corners of 30, clear of the home indicator); on a wide screen a rail beside the book. The page that is open has its tool on a wash of paint. It is drawn on the server and is in the page as sent. It is paper and not glass: nothing is blurred while the feed scrolls under it.
- **Surfaces.** A card is a sheet a shade lighter than the page with a hairline and a soft shadow (corners of 20; a list row 16; a sheet 28). The page to write on is the first card of the journal.
- **Controls.** Targets are at least 44 points. A quiet button is a pill; the one thing a page is for (the Stamp) is filled with the accent. A switch is a switch: a track and a knob. A choice of a few is one track with the chosen one raised on it. Fields are 44 high with text of 16 points, so a phone does not zoom.
- **Sheets** rise from the foot of the page with a grabber and settle in about a fifth of a second; with room about them they are a card in the middle.
- **Type.** What is read as writing stays in the reading face, titles and stamps in the hand; what is pressed, and what explains a setting, is in the system's own face, in Apple's sizes (17 for a row, 15 for a button, 13 for a note, 11 under a tool).
- **Screens.** Every page has a large title; a page inside another has a way back, the name of where it goes after a chevron. Explore's doorways are cards in a grid, each with its drawing on a wash of paint. Search has a rounded field, its filters on a row that scrolls sideways, and its order as a choice of three on one track; its chart is on a card. The almanac's figures are rows on a card. A thought's sheet has its actions as tiles, each with a drawing. The passcode's keys are round, of the paper's own shade. Setup's steps are a track, and each step is on a card. The trash and signing out are in Settings, under "This journal".
- **Nothing yet.** Where a screen has nothing to show (an empty search, the trash, a doorway with nothing in it), it shows a drawing on a wash, a line to say so, and a line to say what would be there.
- **The feed stays a page of the sketchbook.** Its thoughts are not cards: it is what is looked at, not pressed, and each row's height is worked out before it is drawn (spec 07), which a card's padding would put at risk.
- **Motion.** A press gives a little (to 0.97); a sheet rises; a switch slides; a page opens at once, with no fade (cross-document view transitions were tried and taken out: ARCHITECTURE.md § Outside programs). Only `transform` and `opacity` move, on `cubic-bezier(0.22, 1, 0.36, 1)`, and none of it for those who ask for less motion.

It is `apps/web/app/interface.css`, laid over `sketchbook.css`, and `components/ui/tab-bar.tsx`.

## Acceptance criteria

- [x] Every toolkit function is deterministic: same input and seed, byte-identical output (unit tests per primitive), and the specimen page covers every primitive in both themes (visual baseline). (`tests/unit/paper.test.ts`; `tests/visual/screens.spec.ts` "specimen")
- [x] Baked assets are reproducible: `pnpm bake` twice gives identical files, and CI fails when the committed assets differ from a fresh bake. (`tests/unit/bake.test.ts`; `pnpm bake:check` in `static`)
- [x] The baked art set and the critical-path art are within their budgets (`check-budgets.mjs`). (`scripts/check-budgets.mjs`)
- [x] No live SVG filter, `backdrop-filter` or blur filter appears in any scrolling view (a lint over CSS and JSX, plus a runtime check in e2e that inspects computed styles in the feed). (`tests/unit/art-rules.test.ts`; `tests/e2e/design.spec.ts` "more days arrive")
- [x] No layout shift from art or fonts: CLS = 0 on feed load and while scrolling 500 thoughts (performance trace). (`tests/perf/feed.spec.ts` "a ten-second fling"; the layout-shift invariant after every e2e test)
- [x] Visual baselines for every screen and state, phone and desktop, day and night. (`tests/visual/screens.spec.ts`, `tests/visual/journal.spec.ts`: the pictures in `tests/visual/baselines/`, which the owner accepted in their own pass through the app in December 2026)
- [x] axe reports no violations on any screen in either theme; contrast of every ink on every stock checked by a token test. (the axe invariant after every e2e test; `tests/unit/tokens.test.ts`)
- [x] Reduced motion: every animation listed above is replaced by a fade or nothing (e2e with `reducedMotion: 'reduce'`). (`tests/e2e/feed.spec.ts` "with reduced motion")

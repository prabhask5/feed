# 03 — Art direction and design system

The look of Feed is its most important feature after its speed. The owner should open it and feel they are holding a sketchbook someone made by hand for them. This section sets the direction, the toolkit every picture is made with, the rules that keep the art fast, and the process by which the owner approves the look.

## The idea

**A lifetime sketchbook.** Each day is a page. Each thought is a scrap of paper pinned, taped or clipped to that page and stamped with its moment and place. Around the thoughts live the things that collect in a sketchbook over the years: margin doodles, pencil underlines, coffee rings, pressed corners, a ribbon bookmark, little drawings of the moon that night. Years open with a hand-lettered title page. Nothing looks like a web app's card, chip, toggle or shadow.

Inspirations: artists' sketchbooks and field journals, Moleskine and Midori notebooks, travel journals with ticket stubs and rubber stamps, architects' pencil sketches with hatching, letterpress and postmarks, washi tape, index cards, graph and dot-grid paper, bookbinding (endpapers, headbands, ribbon markers), the hand-drawn feel of Paper by FiftyThree and of Excalidraw's strokes, done with the restraint of a good book designer.

**Readable where you read, artistic where you look.** The thought text itself is always set in a calm, highly legible face at a comfortable size on clean paper. The craft lives in the scraps, the stamps, the lettering of dates and years, the dividers, the margins, the transitions and the tools. A thought from 2031 must be as easy to read as a novel.

## Directions to explore (design milestone)

The design milestone (M1) builds three directions as working screens on the same demo archive. They share the toolkit below and differ in paper, palette, lettering and how maximal the collage is.

| Direction                   | Paper and tools                                                                                                                                       | Character                                    |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| **A — Field notebook**      | Cream dot-grid stock, graphite pencil, one black ink, a red pencil for accents, a ribbon bookmark                                                     | Quiet, precise, elegant; the most restrained |
| **B — Scrapbook**           | Mixed scraps: index cards, torn lined paper, kraft tags, graph paper; washi tape, paper clips, rubber stamps in several inks; coloured pencil doodles | Playful and collected; the most maximal      |
| **C — Artist's sketchbook** | Heavy toothy off-white paper, charcoal and graphite, loose watercolour washes as accents, big gestural hand lettering                                 | Expressive and painterly                     |

Each direction must show at least: the feed (phone and desktop, day pages, a year title page, thoughts with and without sketches, with and without place), the composer mid-write and the stamp moment, a sketch in progress, search results, an explore screen (places map), the almanac of a year, the lock screen, and the night theme of the feed.

The owner picks one, or a blend, in the design pull request. The approved direction is then written into this section as fact, replacing this table.

## Night

Night is not grey-on-dark UI. It is a **black-paper sketchbook**: deep warm black stock, white gel pen and chalky pastel pencils, stamps in silver or white ink. It follows the system setting, with a manual override in Settings. Every baked asset and every ink colour has a night value; sketches are re-coloured by palette mapping, not inverted.

## Type

Three roles, all self-hosted (`woff2`, subset, `font-display: swap` with metric-compatible fallbacks so nothing shifts):

| Role        | Use                                                | Candidates (open licence)                                                                              |
| ----------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| **Reading** | Thought text, long reading                         | Newsreader, Literata, Source Serif 4, Fraunces (text optical size), iA Writer Quattro                  |
| **Hand**    | Dates, years, headings, margin notes, empty states | Caveat, Kalam, Gaegu, Shadows Into Light, Reenie Beanie; or a face drawn for this app with the toolkit |
| **Stamp**   | Date/time/place stamps, labels                     | Courier Prime, Special Elite, a condensed grotesque inked through the stamp texture                    |

Numerals in statistics are tabular. Hand lettering for the large year titles is **drawn, not typed**: each year's numerals are composed from the toolkit's sketchy strokes, so 2027 and 2072 look hand made and differ slightly from each other. The design milestone may replace the hand face with lettering drawn for the app if the candidates feel stock.

## The art toolkit (`packages/paper`)

Every picture in the app is made with this toolkit, so all of them share one hand. Each function is pure and seeded: the same input and seed always give the same output, so art is stable between visits and can be cached forever.

- **Sketchy stroke**: turns a clean path (line, rectangle, ellipse, polyline, text outline) into one or more pencil-like passes: slight wobble, overshoot at corners, varying pressure (width), occasional double strokes. Output is SVG path data. Parameters: roughness, bowing, passes, pressure curve, tool (pencil, ink, marker, chalk).
- **Fills**: hatching, cross-hatching, scribble fill, stipple, watercolour wash (baked), each clipped to a shape.
- **Paper**: stocks (dot grid, lined, graph, plain, kraft, index card, watercolour, black) as **baked tiles** (WebP/AVIF, ≤ 30 KB each, seamless, at 1×/2×/3×), with fibre and tooth; deckled and torn edges as precomputed SVG masks; folded corners, punched holes.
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

- `packages/ui-tokens/tokens.json` holds colours (paper stocks, inks, graphite tones, per theme), type ramp, spacing, radii (mostly none), motion durations, and the attachment and stamp variants. `pnpm tokens` regenerates the CSS variables; a test fails on drift.
- Components (`apps/web/components/ui`) are drawn, not styled: buttons are inked labels or stamped tags; toggles are a hand-drawn check box that gets a pencil tick; text fields are lines on the paper; sheets are a fresh sheet of paper sliding over the page; toasts are sticky notes.
- Icons are drawn with the toolkit (pencil, magnifier, compass, book, gear, eraser, pin, tape, map pin, moon). No icon font, no emoji as icons.
- Accessibility is not traded for art: WCAG AA contrast for all text and controls (graphite on paper included), 44×44 touch targets, full keyboard use, visible focus drawn as a pencil circle, screen-reader labels for every drawn control, Dynamic Type honoured by a rem-based ramp.

## Process and the definition of the look

1. **M1 — Toolkit and directions.** The toolkit with a specimen page (`/design`, demo-only) showing every primitive in both themes; three directions as working screens on the demo archive, deployed to a preview the owner opens on the phone; screenshots of every required screen of every direction in the pull request.
2. **The owner picks** (or asks for changes; iterate on the same preview).
3. **M2 — The design system.** The approved direction is built into tokens, components and the feed shell; visual baselines are committed.
4. After approval, the **visual baselines** (Playwright, WebKit iPhone and Chromium desktop, fixed demo data, frozen clock, fonts loaded, both themes) are the definition of the look. Changing one is a design change with before and after images in the pull request.

## Acceptance criteria

- [ ] Every toolkit function is deterministic: same input and seed, byte-identical output (unit tests per primitive), and the specimen page covers every primitive in both themes (visual baseline).
- [ ] Baked assets are reproducible: `pnpm bake` twice gives identical files, and CI fails when the committed assets differ from a fresh bake.
- [ ] The baked art set and the critical-path art are within their budgets (`check-budgets.mjs`).
- [ ] No live SVG filter, `backdrop-filter` or blur filter appears in any scrolling view (a lint over CSS and JSX, plus a runtime check in e2e that inspects computed styles in the feed).
- [ ] No layout shift from art or fonts: CLS = 0 on feed load and while scrolling 500 thoughts (performance trace).
- [ ] Visual baselines for every screen and state, phone and desktop, day and night, approved in the design pull request.
- [ ] axe reports no violations on any screen in either theme; contrast of every ink on every stock checked by a token test.
- [ ] Reduced motion: every animation listed above is replaced by a fade or nothing (e2e with `reducedMotion: 'reduce'`).

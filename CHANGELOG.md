# Changelog

Notable changes to Feed. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## Unreleased

### Changed

- The interface: a bar of tools on every page of the journal, the page to write on as a card, buttons and switches that look like what they are, sheets that rise from the foot of the page, explore's doorways as illustrated cards, drawings where a screen is empty, and pages that fade into one another. The trash and signing out are in Settings. The sketchbook is behind it all, as before.

### Added

- The workspace: a Next.js app and the packages it will be built from.
- A health endpoint at `/api/v1/health`.
- A demo page at `/demo` that shows the newest pages of an invented ten-year archive, generated in the browser.
- Demo-only mode (`FEED_DEMO_ONLY=true`), in which every page is the demo.
- A container image in two variants, `feed` and `feed-lite`, and a compose file.
- The art toolkit: a sketchy stroke, fills, paper stocks, stamps, more than a hundred margin doodles, the moon and weather, chart primitives, drawn year numerals and a pencil map of the world.
- The design, an artist's sketchbook, as working screens on the demo archive at `/design`: feed, year title page, composer and stamp, sketch, search, places, year book, lock and night.
- The feed on the demo archive: one endless page drawn a few rows at a time, with a time ruler, a calendar to jump to any date, the pinned strip and a ribbon back to today. It stays smooth on an invented forty years and 200,000 thoughts.
- The database: every table of the journal on your own Supabase, with migrations that run by themselves at every start.
- A setup wizard, and sign-in with a passcode: five wrong tries lock it for a while, and `RESET_PASSCODE=true` lets you choose a new one.
- An API at `/api/v1` with tokens for other programs, described at `/api/v1/openapi.json`. A program can write a thought with `POST /api/v1/thoughts`.
- A lock on each device: after five minutes away Feed asks for the passcode again, checks it without the network, and can be opened with Face ID or Touch ID instead.
- The journal can be written in. A thought is saved on the device the moment it is stamped, with or without a network, and reaches the server exactly once; other devices show it when asked.
- The journal's page is the whole sketchbook: every day you have written, with its heading and moon, the months, the quiet gaps and each year's title page, the ruler, the calendar and the pinned strip, on your own thoughts.
- Settings has the rest of what it should: the theme (as the system, day, night), how soon the app locks, changing the passcode, and the devices that are signed in, each of which can be signed out, or all at once.
- Meaning, off until you switch it on in Settings: your server reads each thought with a small embedding model of its own (23 MB, in the full image), and nothing leaves it. With it: echoes on a thought (the thoughts of other days most like it), "ideas" beside "words" in search, the constellation (every thought a point near the thoughts it is like, gatherings circled and named, coloured by year, played back in time; kept on the device for when there is no network), and themes over time in the almanac.
- A daily nudge, off until you ask for it in Settings: one notification a day at a moment of its own inside the hours and days you choose. It says "A blank page is waiting." and carries nothing of yours.
- API tokens in Settings ("Other programs"), and how to make the iOS Shortcut that sends a thought with one: `docs/shortcut.md`.
- Print a year as a book: A5 pages, the year in figures at the front, every thought in order, an index of tags and places at the back with page numbers. "print this year" on a year's book.
- The API is whole: list thoughts (with what changed since a moment), change them, throw them away, read their earlier versions, sketches and places, rename a place, and take the journal out or bring a file in. All of it is in `/api/v1/openapi.json`.
- Export everything as one zip of plain files (a line of JSON for each thought, a Markdown page for each day, each sketch as an SVG), from Settings, with or without a network.
- Bring in a Feed export, Markdown or plain text, CSV, Day One's JSON, or notes saved as text: a preview first, and the same file twice adds nothing.
- Prompt cards, off until you choose otherwise: a question above the blank page from a deck of two hundred, or your own. Tap for another; retire any; a thought written under one keeps it.
- Answer a past thought: `reply` on its sheet, or `answer this` on a thought met again in "On this day" or the riffle. The answer says what it answers, and both show the thread.
- `/new?text=…` opens the composer with words handed over from elsewhere.
- The almanac: what your journal adds up to. The life (year by year, totals, your first and latest thoughts, the earliest and latest you were up thinking, every week as a square, your rhythms, places and words) and a book for each year (how it opened and closed, month by month, the words that were that year's own, its busiest day, its places, its sketches, then and now).
- Explore: eight doorways back into the journal. On this day, riffle, a map of your places, the clock, the index of tags and places, word lens, the sketchbook, threads; and echoes of any thought. All on the device, all offline.
- Search: every thought, as you type, on the device and offline. Words by their beginning, `"phrases"`, `#tags`, `-exclusions`, and filters (`in:2027`, `in:march`, `before:`, `after:`, `at:`, `hour:`, `has:sketch`, `is:pinned`, `is:night`, `weather:rain`); the matches under a swipe of the marker, by year, with a histogram of when they happened.
- Weather and neighbourhood names, each off until you switch it on in Settings: your server asks Open-Meteo for the weather where a thought was written, and a geocoder for a closer name than the nearest town. Only rounded coordinates and a date are sent.
- Place: switch on `Stamp where I am` in Settings and each thought is stamped with the nearest town, worked out on the device with no network. Thoughts written in the same spot share a place, which you can rename ("Home"); where a thought or a place is can be forgotten, keeping the name. A thought written after dark has a small star.
- Sketching: a pad under the composer with a pencil, a pen, a marker and an eraser, five inks, undo and redo, a dot guide and three shapes of sheet. A pen presses as hard as you do; two fingers move and enlarge the sheet. A drawing is stamped with words or without.
- Sketches are drawn in the feed in their own inks by day and by night, on every device, and a thought's sketch can be watched being drawn again.
- Tap a thought to open it: edit it (every earlier version is kept, and you can see what changed), pin it, copy it or throw it away. What is thrown away can be taken back from a note or from the trash, and the trash empties itself after thirty days.
- Feed opens where you left it, if you come back within the hour.
- A thought you began and did not stamp is still in the composer the next time you open Feed.
- A thought can be given the moment it was really written, and goes on that day's page.
- Feed opens and works with no network after one launch, and a new edition takes over the next time it is opened, never in the middle of a session.
- Night: black paper, following the system setting.
- An installable app: a drawn icon, launch images for iPhone and iPad, and a service worker, so Feed opens with no network after one visit.
- The API says what an instance is (`GET /api/v1/instance`), signs in a program that keeps its own tokens (`kind: "client"`, `POST /auth/refresh`), keeps a copy of the journal in step (`POST /sync/push`, `GET /sync/pull`), and answers calls from any origin that carry a token.
- The API does everything the app does: a thought with its place, drawing, answer and card; the trash; places; every setting; prompt cards; search in the whole query language, the doorways and the almanac, worked out on the server by the app's own code. `docs/api.md` lists every route.
- The place chip offers your other places nearby, a press at a time; a thought can be moved to another place afterwards, from its sheet.
- Search has controls for place, time of day, weather and dates, behind `more`.
- A sketch can be saved from its thought as a PNG or an SVG.
- The almanac leaves out the little words of Spanish, French, German, Portuguese, Italian and Dutch thoughts as it does English ones, and draws this year's bar as unfinished.
- A device keeps up to 200 MB of drawings fetched from the server.
- The map of places names the largest towns in view when it is brought nearer.
- What a thought answers is on a torn slip, and threads hang from a pencilled line. The pencil has its grain, and a pen held low draws broader.

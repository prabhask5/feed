# 10 — Place, weather and sky

Where and under what sky a thought was written is part of its memory. Each is optional and works offline.

## Place

- **Switch** in Settings: off by default; turning it on asks for the browser's location permission from a button (never on launch).
- **Getting a fix**: when the composer opens, `getCurrentPosition` with `maximumAge` 10 min and a 5 s timeout, low accuracy first. A fix that arrives after the stamp is still attached to the thought if it arrives within 30 s (an edit that does not create a revision, because it completes the stamp). No fix: the thought has no place; the stamp says nothing rather than guessing. iOS behaviour of Home Screen apps for permissions and prompts must be verified on a device and written in ARCHITECTURE.md § Outside programs.
- **Offline geocoding on the device**: a bundled place list derived from GeoNames `cities500` (CC BY 4.0, attributed in Settings and README) reduced to name, admin1, country code, lat, lng, population, packed into a compact binary with a spatial grid index (target ≤ 2.5 MB, loaded lazily in the query worker and cached by the service worker). Nearest populated place within 25 km gives a name like "Brooklyn, New York"; beyond that, the admin region or country ("somewhere over Nebraska"), or "at sea".
- **Refinement on the server** (optional, off by default): the place job asks the configured geocoder (Nominatim by default, respecting its usage policy: 1 request/s, a descriptive User-Agent, cached per rounded coordinate) for a neighbourhood-level name and stores it in `fd_places`. The phone never calls a geocoder directly.
- **Places are shared**: thoughts within 150 m of an existing place reuse it, so "Home" or "the café on 5th" collect thoughts. The owner can rename a place ("Home", "Grandma's") and the rename applies to all its thoughts; names are the owner's words on the stamp.
- Coordinates are kept (rounded to ~1 m) for the map (spec 11). The owner can clear coordinates for any thought or for all thoughts at a place, keeping only the name.

## Weather

- Optional, off by default. The weather job fills `weather` for thoughts with coordinates: Open-Meteo forecast API for thoughts from the last 48 hours, the Open-Meteo historical archive for older ones (so offline thoughts and imports get weather too). Coordinates are rounded to 0.1° before sending.
- Shown as a small drawn glyph on the stamp (sun, cloud, rain, snow, storm, fog, wind) with the temperature in the owner's unit.

## Sky (computed, never sent anywhere)

- **Moon**: the phase on each page's date, computed on the device (a standard lunar phase algorithm, accurate to within a day), drawn with the toolkit beside the day header.
- **Sun**: with coordinates, sunrise and sunset for that day and place (NOAA solar equations); a thought written after dark gets a tiny star on its stamp; the clock view (spec 11) shades night hours.
- **Seasons** for the hemisphere of the place, used by the almanac (spec 12).

## As built: the list of places and the sky's arithmetic

- **The list** (`apps/web/public/geo/places.bin`, made by `pnpm places <folder of GeoNames files>` and committed): every place of `cities500`, 237,587 of them, with its name, its region (the first-order division's name, or the country's where there is none), its position to a 4,096th of a degree (27 m at most) and its population on a logarithmic scale. Places are sorted into one-degree cells with an index of where each cell begins. The file is that, gzipped: 2.37 MB against a budget of 2.5. Its layout is at the top of `packages/shared/src/geo.ts`, which reads it.
- **A name** is `Town, Region` for the nearest place within 25 km (just `Town` when the two are the same word). Nearest means nearest: in a city it is often a neighbourhood ("Bushwick, New York"), which the owner can rename. With no place within 25 km it is `somewhere over Region`, by the nearest place within 250 km. With none within 250 km it is `at sea`, or `Antarctica` south of 60° S. The list knows towns and not coastlines, so the middle of an ice sheet is also "at sea".
- **A lookup** reads the cells a circle of that size can reach, going round at the antimeridian and taking the whole row near a pole: 0.003 ms on average and about 1 ms at worst.
- **The sun** (`packages/shared/src/sky.ts`): sunrise and sunset by the NOAA solar calculator's equations (the sun's upper edge on the horizon, 0.833° allowed for the air), within three minutes of published tables; "the sun did not set" and "did not rise" are answers of their own. A thought is _after dark_ when it was written before that day's sunrise or after its sunset at its place.
- **Seasons** go by whole months (March to May is spring north of the equator) and are turned about south of it; with no place, the north's.
- **The moon** is in `packages/paper/src/sky.ts` (`moonPhase`), as the day headings draw it.

## As built: place on the device

- **The switch** is in Settings (a sheet from the foot of the journal's page, until Settings is a screen of its own): `Stamp where I am`, off by default. Switching it on is the one moment the browser may ask for its permission. It does two things: it sets `place` in the owner's settings, which sync, and it marks _this device_ as allowed to ask (`fd-place-here` in its own storage). A device where the owner has not pressed the switch never asks, whatever the settings say, and Settings says so there ("On, on your other devices").
- **A fix** is asked for when the journal's page has loaded, if place is on and the device is allowed: `getCurrentPosition`, low accuracy, a fix up to ten minutes old accepted, five seconds allowed. A fix of the last five minutes is not asked for again. The code that does this is fetched after the page has loaded.
- **Its name** comes from the list of places, read in a worker (`workers/places.worker.ts`), which fetches the list from this server the first time and unpacks it; the service worker keeps the list in a cache of its own (`fd-geo-1`) that outlives new builds of the app.
- **The chip** beside the Stamp shows the place that will be stamped. Pressed, the thought being written goes without one ("no place"); the next thought has it again. A thought given another moment (the `now` chip) is not stamped with where the device is now.
- **At the stamp**, the thought is given the coordinates (to five decimal places) and a place: the nearest of the owner's places within 150 m that still has coordinates, or a new one with the name from the list. The place is made in the same transaction and sent before the thought (`place.create`).
- **A late fix.** A thought stamped while there was no fix asks for one; a fix in hand within 30 seconds of the stamp completes the thought (`thought.locate`). The server fills only a thought that has no coordinates and no place, and a place given to a thought that had none does not count as an edit: no revision, no "ed." mark. (`packages/shared/src/fix.ts`; migration 0005.)
- **Renaming** is in the thought's sheet: `rename this place` gives the place the owner's word (`place.rename`, source `owner`), which is then on the stamp of every thought written there, on every device. Thoughts point at the place; none of them is edited.
- **Forgetting where**: `forget where this was` clears one thought's coordinates (`thought.unlocate`); `forget where this place is` clears the place's and those of every thought there (`place.clear`). The name stays on the stamps. A place without coordinates collects no new thoughts.
- **After dark.** A thought with coordinates that was written before sunrise or after sunset there has a small star beside its stamp.
- **Settings sync** by an operation, `settings.set`, which changes only what it names and makes the row the first time.
- **Choosing among nearby places.** The chip offers, a press at a time, the owner's other places within a kilometre of where the device is (the nearest first, four at most), and after them "no place"; another press comes back to where it began. A thought stamped with a chosen place is at that place and keeps the coordinates of where the device really was. The next thought begins again from where the device is.
- **Moving a thought by hand.** In the thought's sheet, `it was somewhere else` (or, for a thought with no place, `say where this was`) lists the owner's places, narrowed by what is typed. The thought takes the place and the place's own position; where the device was is not kept. For a thought that had a place this is an edit: the version before is kept and the stamp says "ed.". A thought that had none is simply given one, as a late fix would. It is sent as `thought.edit` with `place_id`, `lat`, `lng`.

## As built: what the server asks of others

Both jobs are in `apps/web/lib/server/outside.ts`, run once an hour from the server's loop, and do nothing at all until their switch is on in Settings (`Neighbourhood names`, `Weather`). Each says there, in a sentence, what it sends.

- **Neighbourhood names.** For each place the device named that still has coordinates, the geocoder is asked `reverse` at zoom 16 with the coordinates rounded to three decimal places (about 110 m). Two places that round to the same spot are one question. Questions are 1.1 s apart, thirty places a run at most, with a `User-Agent` that names Feed (`FEED_GEOCODER_USER_AGENT`). The name is the smallest named part and its town ("Victoria, City of Westminster"); it replaces the device's name and marks the place `server`. When the geocoder has nothing smaller than a town, the device's name stays and the place is marked all the same, so that it is not asked about again. A place the owner has named is never touched. A busy or absent geocoder ends the run and changes nothing.
- **Weather.** Thoughts with coordinates and no weather, sixty a run, newest first, are grouped by day and by spot (a tenth of a degree, about 11 km): one question per group, for that one date, 250 ms apart. Thoughts of the last **seven days** are asked of the forecast endpoint and older ones of the archive. (The spec first said 48 hours. Checked against Open-Meteo, the archive answers 500 for days it does not have yet while the forecast endpoint has them: ARCHITECTURE.md § Outside programs.) The hour the thought was written in gives a weather code, a temperature and a wind, kept as `{ "kind", "temp_c" }` on the thought. That is not an edit; the thought's `seq` moves on, so devices pull it. A day the service fails on is skipped and asked about next time; three failures end the run; a thought more than fourteen days old that the service has no hour for is marked as having none.
- **On the stamp**: the glyph (clear, cloud, rain, snow, fog, wind; a storm is drawn as rain until the toolkit has a storm) and the temperature, in Fahrenheit where the device's region writes it so (the United States and five others) and Celsius everywhere else. There is no setting for the unit yet.
- The endpoints can be pointed elsewhere (`FEED_GEOCODER_URL`, `FEED_WEATHER_URL`, `FEED_WEATHER_ARCHIVE_URL`).

## Acceptance criteria

- [x] With place off, no geolocation call is made (e2e spy). (`tests/e2e/place.spec.ts` "with place off, the device is never asked where it is": every call of `getCurrentPosition` and `watchPosition` counted, with the setting off, and with it on from another device)
- [x] Offline geocoder: names for a fixture set of coordinates (cities, suburbs, rural, ocean, poles, antimeridian) match the expected names; lookup ≤ 2 ms after load (unit + benchmark); data file within budget. (`tests/unit/geo.test.ts`: sixteen spots, the antimeridian, the 25 km rule, every lookup of a sweep of the globe under 2 ms, and the file within `geocoderKb`; `pnpm budgets` reports the file too)
- [x] A late fix within 30 s is attached; after 30 s it is not (unit with fake clock). (`tests/unit/fix.test.ts`; `tests/e2e/place.spec.ts` "a fix that comes just after the stamp completes it"; `tests/unit/local.test.ts` and `tests/db/sync.test.ts` for its not being an edit)
- [x] Place reuse within 150 m; rename applies to all its thoughts (db + e2e). (`tests/unit/local.test.ts` "places", `tests/db/sync.test.ts` "places and settings", `tests/e2e/place.spec.ts`)
- [x] Refinement and weather jobs respect rate limits and rounding, are idempotent, and send nothing when switched off (unit with fake HTTP server; network assertion). (`tests/unit/outside.test.ts`, against an HTTP server of the test's own that records every request; `tests/db/jobs.test.ts` for the rows they read and write through the service role)
- [x] Moon phase and sunrise/sunset match published tables for fixture dates and places (unit). (`tests/unit/sky.test.ts` (London, New York, Sydney and Quito at solstices and an equinox; Tromsø and McMurdo for the polar day and night), `tests/unit/paper.test.ts` (the moon))

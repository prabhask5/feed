# 10 — Place, weather and sky

Where and under what sky a thought was written is part of its memory. Each is optional and works offline.

## Place

- **The switch**, "Say where I am" in Settings, is off by default. Switching it on is the one moment the browser may ask for its permission. It does two things: it sets `place` in the owner's settings, which sync, and it marks _this device_ as allowed to ask (`fd-place-here` in its own storage). A device where the owner has not pressed the switch never asks, whatever the settings say.
- **A fix** is asked for when the blank page is at rest, if place is on and the device is allowed: `getCurrentPosition`, low accuracy, a fix up to ten minutes old accepted, five seconds allowed. The line under the page then names the place that will be noted.
- **When a thought is printed** it is given the coordinates (five decimal places, about a metre) and a place: the nearest of the owner's places within 150 m that still has coordinates, or a new one with a name from the list below. The place is made in the same transaction and sent before the thought (`place.create`). With no fix a thought says nothing about where, rather than guess.
- **A late fix.** A fix in hand within 30 seconds of the printing completes the thought (`thought.locate`), which is no correction. The server fills only a thought that has no coordinates and no place. (`packages/shared/src/fix.ts`)
- **The owner's names.** Under Settings, "Places" lists them with how many thoughts each has. A place renamed ("Home", "Grandma's") says so on every thought written there, on every device; none of them is edited. "Forget where it is" clears the place's coordinates and those of every thought there; the name stays, and the place collects no new thoughts.
- **By the API** a single thought can also be given another place, or be made to forget its own (`PUT` and `DELETE /thoughts/:id/location`).

## Weather

Optional, off by default. The server fills `weather` for thoughts with coordinates (below). It is in the ears of the paper, in the lead's picture and on a story's page.

## Sky (computed, never sent anywhere)

- **The moon** of a day: a standard lunar phase algorithm, accurate to within a day. It is in the paper's ear, in the picture by night, and on a story's page.
- **The sun**: with coordinates, sunrise and sunset for that day and place (NOAA's equations). A thought written after dark has a night picture, and `is:night` finds it (spec 11).

## The list of places and the sky's arithmetic

- **The list** (`apps/web/public/geo/places.bin`, made by `pnpm places <folder of GeoNames files>` and committed): every place of `cities500`, 237,587 of them, with its name, its region (the first-order division's name, or the country's where there is none), its position to a 4,096th of a degree (27 m at most) and its population on a logarithmic scale. Places are sorted into one-degree cells with an index of where each cell begins. The file is that, gzipped: 2.37 MB against a budget of 2.5. Its layout is at the top of `packages/shared/src/geo.ts`, which reads it.
- **A name** is `Town, Region` for the nearest place within 25 km (just `Town` when the two are the same word). Nearest means nearest: in a city it is often a neighbourhood ("Bushwick, New York"), which the owner can rename. With no place within 25 km it is `somewhere over Region`, by the nearest place within 250 km. With none within 250 km it is `at sea`, or `Antarctica` south of 60° S. The list knows towns and not coastlines, so the middle of an ice sheet is also "at sea".
- **A lookup** is done in a worker (`workers/places.worker.ts`), which fetches the list from this server the first time; the service worker keeps it in a cache of its own (`fd-geo-1`) that outlives new builds of the app. It reads the cells a circle of that size can reach, going round at the antimeridian and taking the whole row near a pole: 0.003 ms on average and about 1 ms at worst.
- **The sun** (`packages/shared/src/sky.ts`): sunrise and sunset by the NOAA solar calculator's equations (the sun's upper edge on the horizon, 0.833° allowed for the air), within three minutes of published tables; "the sun did not set" and "did not rise" are answers of their own. A thought is _after dark_ when it was written before that day's sunrise or after its sunset at its place.

## What the server asks of others

Both jobs are in `apps/web/lib/server/outside.ts`, run once an hour from the server's loop, and do nothing at all until their switch is on in Settings ("Closer names" under Places, and "Note the weather"). Each says there, in a sentence, what it sends.

- **Neighbourhood names.** For each place the device named that still has coordinates, the geocoder is asked `reverse` at zoom 16 with the coordinates rounded to three decimal places (about 110 m). Two places that round to the same spot are one question. Questions are 1.1 s apart, thirty places a run at most, with a `User-Agent` that names Feed (`FEED_GEOCODER_USER_AGENT`). The name is the smallest named part and its town ("Victoria, City of Westminster"); it replaces the device's name and marks the place `server`. When the geocoder has nothing smaller than a town, the device's name stays and the place is marked all the same, so that it is not asked about again. A place the owner has named is never touched. A busy or absent geocoder ends the run and changes nothing. One answer that says nothing (the service is unwell, the answer is cut off, a page of something in between) leaves that place for the next run and goes on with the ones after it; three end the run.
- **Weather.** Thoughts with coordinates and no weather, sixty a run, newest first, are grouped by day and by spot (a tenth of a degree, about 11 km): one question per group, for that one date, 250 ms apart. Thoughts of the last **seven days** are asked of the forecast endpoint and older ones of the archive. (Checked against Open-Meteo: the archive answers 500 for days it does not have yet while the forecast endpoint has them: ARCHITECTURE.md § Outside programs.) The hour the thought was written in gives a weather code, a temperature and a wind, kept as `{ "kind", "temp_c" }` on the thought. That is not an edit; the thought's `seq` moves on, so devices pull it. A day the service fails on, or answers for with something that cannot be read, is skipped and asked about next time; three failures end the run; a thought more than fourteen days old that the service has no hour for is marked as having none.
- The endpoints can be pointed elsewhere (`FEED_GEOCODER_URL`, `FEED_WEATHER_URL`, `FEED_WEATHER_ARCHIVE_URL`).

## Acceptance criteria

- [x] With place off, no geolocation call is made (e2e spy). (`tests/e2e/place.spec.ts` "until it is switched on here, the device is never asked where it is": every call of `getCurrentPosition` and `watchPosition` counted, with the setting off, and with it on from another device)
- [x] Offline geocoder: names for a fixture set of coordinates (cities, suburbs, rural, ocean, poles, antimeridian) match the expected names; lookup ≤ 2 ms after load (unit + benchmark); data file within budget. (`tests/unit/geo.test.ts`: sixteen spots, the antimeridian, the 25 km rule, every lookup of a sweep of the globe under 2 ms, and the file within `geocoderKb`; `pnpm budgets` reports the file too)
- [x] A late fix within 30 s is attached; after 30 s it is not (unit with fake clock). (`tests/unit/fix.test.ts`; `tests/e2e/place.spec.ts` "a fix that comes just after a thought was printed completes it"; `tests/unit/local.test.ts` and `tests/db/sync.test.ts` for its not being an edit)
- [x] Place reuse within 150 m; rename applies to all its thoughts (db + e2e). (`tests/unit/local.test.ts` "places", `tests/db/sync.test.ts` "places and settings", `tests/e2e/place.spec.ts`)
- [x] Refinement and weather jobs respect rate limits and rounding, are idempotent, and send nothing when switched off (unit with fake HTTP server; network assertion). (`tests/unit/outside.test.ts`, against an HTTP server of the test's own that records every request; `tests/db/jobs.test.ts` for the rows they read and write through the service role)
- [x] However the geocoder and the weather fail, nothing is settled by it, one bad answer does not keep the rest waiting, and the next run makes good. (`tests/unit/stand-ins.test.ts`, against stand-ins that fail on request)
- [x] Moon phase and sunrise/sunset match published tables for fixture dates and places (unit). (`tests/unit/sky.test.ts` (London, New York, Sydney and Quito at solstices and an equinox; Tromsø and McMurdo for the polar day and night), and the moon)

# Specification

What Feed must do, and the tests that prove it. Each section ends with **acceptance criteria**; each ticked box names the test that holds it.

| #   | Section                                                | Covers                                                                                    |
| --- | ------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| 01  | [Product](01-product.md)                               | Who it is for, the experience, the screens                                                |
| 02  | [Architecture](02-architecture.md)                     | Packages, runtime, server jobs, configuration                                             |
| 03  | [Art direction and design system](03-art-direction.md) | The sketchbook look, the art toolkit, motion, the design process and baselines            |
| 04  | [Data model](04-data-model.md)                         | Tables, revisions, time zones, deletes, the `seq` cursor                                  |
| 05  | [Auth and privacy](05-auth-privacy.md)                 | Passcode, lock screen, sessions, what leaves the server                                   |
| 06  | [Offline and sync](06-offline-sync.md)                 | Local store, outbox, pull, Realtime, conflicts, storage persistence                       |
| 07  | [The feed](07-feed.md)                                 | Infinite scroll, days and years, the scrubber, jumping in time                            |
| 08  | [Capture](08-capture.md)                               | Writing a thought, stamping, editing, revisions, trash                                    |
| 09  | [Sketching](09-sketching.md)                           | The drawing canvas, tools, Pencil, storage, replay                                        |
| 10  | [Place, weather and sky](10-place-weather-sky.md)      | Location, offline geocoding, weather, moon and sun                                        |
| 11  | [Search and explore](11-search-explore.md)             | Full-text search and the creative ways back into the past                                 |
| 12  | [Almanac](12-almanac.md)                               | Statistics, firsts and lasts, year books                                                  |
| 13  | [Sparks](13-sparks.md)                                 | Ways to generate thoughts: prompts, replies to past self, nudges, Shortcut                |
| 14  | [Meaning](14-meaning.md)                               | Embeddings, related thoughts, the constellation (no language model)                       |
| 15  | [Import, export and API](15-import-export-api.md)      | Formats, the REST API, the printable year                                                 |
| 16  | [PWA and iPhone](16-pwa-iphone.md)                     | Install, service worker, iOS rules, haptics                                               |
| 17  | [Performance](17-performance.md)                       | Budgets, techniques, how they are measured                                                |
| 18  | [Deployment](18-deployment.md)                         | Image, hosting, previews and demo mode, monitoring, backups                               |
| 19  | [Testing and CI](19-testing-ci.md)                     | Test layers, the seed archive, CI jobs, the `required` gate                               |
| 20  | [Dependencies](20-dependencies.md)                     | Every dependency and why                                                                  |
| 21  | [Public readiness](21-public-readiness.md)             | The end state of the repository                                                           |
| 22  | [The API, whole](22-client-api.md)                     | Everything the app does, for any client given only the server's address                   |
| 23  | [The Edition](23-the-edition.md)                       | The newspaper look that takes the place of the sketchbook: papers, type, pictures, motion |

Conventions: "must" is a requirement with a test; "should" is a default that may change with a reason written here. "The owner" is the one person who uses an instance. Times are shown in the time zone the thought was written in unless a section says otherwise.

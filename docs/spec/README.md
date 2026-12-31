# Specification

What Feed must do, and the tests that prove it. Each section ends with **acceptance criteria**; each ticked box names the test that holds it. A section that has gone leaves its number unused, so that a number means the same thing everywhere.

| #   | Section                                           | Covers                                                                        |
| --- | ------------------------------------------------- | ----------------------------------------------------------------------------- |
| 01  | [Product](01-product.md)                          | Who it is for, the experience, the screens and their addresses                |
| 02  | [Architecture](02-architecture.md)                | Packages, runtime, workers, server jobs, configuration                        |
| 04  | [Data model](04-data-model.md)                    | Tables, revisions, time zones, deletes, the `seq` cursor                      |
| 05  | [Auth and privacy](05-auth-privacy.md)            | Passcode, the lock, sessions, what leaves the server                          |
| 06  | [Offline and sync](06-offline-sync.md)            | Local store, outbox, pull, Realtime, conflicts, what the owner is told        |
| 07  | [A day's paper](07-the-paper.md)                  | How a day is laid out, getting about, a story, corrections, throwing away     |
| 08  | [Writing](08-writing.md)                          | The blank page, printing, drafts, the keyboard                                |
| 09  | [Drawings](09-drawings.md)                        | The drawings thoughts had before The Edition, and how they are kept           |
| 10  | [Place, weather and sky](10-place-weather-sky.md) | Location, offline geocoding, weather, moon and sun                            |
| 11  | [Papers and search](11-papers-and-search.md)      | Every paper so far, and finding a story in them                               |
| 12  | [The back page](12-the-back-page.md)              | The year as a crossword, and three clues                                      |
| 13  | [Writing from anywhere](13-from-anywhere.md)      | The Shortcut, the Action button, an address with words in it, tokens          |
| 15  | [Import, export and API](15-import-export-api.md) | Formats, and the REST API                                                     |
| 16  | [The installed app and iPhone](16-pwa-iphone.md)  | Install, the service worker, new editions, iOS rules                          |
| 17  | [Performance](17-performance.md)                  | Budgets, techniques, how they are measured                                    |
| 18  | [Deployment](18-deployment.md)                    | Image, setup, hosting, demo mode, monitoring, backups                         |
| 19  | [Testing and CI](19-testing-ci.md)                | Test layers, the app beside its design, the seed archive, the `required` gate |
| 20  | [Dependencies](20-dependencies.md)                | Every dependency and why                                                      |
| 22  | [The API, whole](22-client-api.md)                | Everything the app does, for any client given only the server's address       |
| 23  | [The Edition](23-the-edition.md)                  | The look: papers, type, pictures, motion, and how it is held to its design    |
| 24  | [The connection](24-the-connection.md)            | The page that watches what goes between a device and Supabase                 |

Conventions: "must" is a requirement with a test; "should" is a default that may change with a reason written here. "The owner" is the one person who uses an instance. "The Edition" is the look that Feed has had since its second version, and "before The Edition" is the sketchbook that it was, whose thoughts and drawings it still keeps. Times are shown in the time zone the thought was written in unless a section says otherwise.

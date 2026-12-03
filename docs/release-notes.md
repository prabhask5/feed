# Release notes

## 1.0.0 (not yet released)

The first release. It is written here ahead of the tag, which waits for the owner's own pass through the app.

Feed is a self-hosted, single-owner journal of passing thoughts: one container on your own Supabase, installed on an iPhone as a web app, working with no network.

### What is in it

- **Writing.** The app opens to a cursor. A thought is a few words or a sketch, stamped with the moment and, if you switch it on, the place, the weather and the sky. It is kept on the device the moment it is stamped and reaches the server once.
- **The sketchbook.** One endless feed of days, with the look of paper, pencil and ink, by day and by night. It is meant to feel the same with 200,000 thoughts as with 20.
- **Sketches.** A drawing pad with a pencil, a pen and a marker, in five inks; pressure and the lean of a pen; undo, erasers, and the drawing played back. Saved as PNG or SVG.
- **Finding.** Search as you type, with a query language and controls for place, time of day, weather and dates; on this day; a riffle through old pages; a map of your places; a clock of when you write; an index of tags and places; threads of thoughts that answer earlier ones.
- **The almanac.** What the years add up to, and a book for each year, which prints as A5 pages.
- **Sparks.** Prompt cards, answers to your past self, an optional daily nudge, and an iOS Shortcut.
- **Meaning, if you want it.** Echoes of a thought, search by idea, and a constellation of everything you have written, worked out by a small model inside your own container. Off until you switch it on. No language model reads your journal, and nothing is sent to one.
- **Yours.** A passcode and a lock; export of everything as plain Markdown, JSON and SVG; import from Markdown, CSV, Day One and Apple Notes; an API that does everything the app does ([`api.md`](api.md)).

### Before you rely on it

These were not checked on a real iPhone when these notes were written, and are the first things to try: notifications arriving, the safe areas, the keyboard, where the phone thinks it is, the Pencil, and saving a file from the installed app. Web push has not been sent through a real push service.

### Setting up

[`deploy.md`](deploy.md) and the [README](../README.md). Meaning needs the `pgvector` extension in your Supabase project.

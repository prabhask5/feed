# 13 — Writing from anywhere

A thought does not have to begin in the app.

- **The Home Screen icon** opens to the blank page, and so does `/new`.
- **An address with words in it**, `/new?text=The%20ferry%20was%20late`, opens to a page with those words on it, to be printed or gone on with. The words are taken off the address at once. A bookmark, a share sheet or an Action button that opens an address can use it.
- **The iOS Shortcut** ("Hey Siri, feed thought", the Action button, a tap on the back of the phone) prints without opening the app: it sends `POST /api/v1/thoughts` with a token. How to make it is in [`docs/shortcut.md`](../shortcut.md).
- **Tokens** are made and stopped under Settings, "API tokens"; "Write from anywhere" has the steps of the Shortcut and leads there. One is shown once and kept only as a hash; one that is stopped is refused at once (spec 05).
- **Any program** can do the same, and everything else, through the API (spec 22).

What comes in this way is on every open device within a quarter of a minute.

## Acceptance criteria

- [x] `/new?text=…` puts the words on the page, and off the address. (`tests/e2e/write.spec.ts`)
- [x] A token is made, writes a thought with a place that then shows in the app, and is refused once it is stopped. (`tests/e2e/shortcut.spec.ts`)

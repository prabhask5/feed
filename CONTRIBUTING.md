# Contributing to Feed

Thank you for looking. Feed is maintained by one person in spare time, so small, focused changes are the easiest to take.

- **A bug**: [open an issue](https://github.com/prabhask5/feed/issues/new/choose) with what you did, what happened, and the version (Settings → About). Please leave your own thoughts out of it: everything can be shown on the demo's invented ones.
- **A vulnerability**: never in an issue. See [`SECURITY.md`](SECURITY.md).
- **A feature, or a change to the look**: open an issue before you write it, so that nobody works for nothing.

[`docs/development.md`](docs/development.md) has the setup and every command. [`ARCHITECTURE.md`](ARCHITECTURE.md) explains how it works: read the part you touch. [`CLAUDE.md`](CLAUDE.md) holds the rules of the codebase, for people and for programs.

## How a change goes

1. Read [the part of the specification](docs/spec/README.md) for the behaviour you touch. Decide what the behaviour should be before writing code.
2. Write the test first, in `tests/`. Then make it pass.
3. A new screen, movement or message gets its moment in one of the demo's journeys, and a journey that has changed is measured again (`pnpm demo:lengths`). Then watch it from its beginning, on a phone's size and on a computer's.
4. Update what the change makes untrue: `README.md` for what one can see, the specification for behaviour, `ARCHITECTURE.md` for how it works, and `CHANGELOG.md`. When the code and a document disagree, fix one of them in the same change.
5. Open one focused pull request. It is merged, squashed, when `ci / required` is green.

## What it will not become

Language-model features of any kind, more than one user, sharing or social features, reminders, photos, drawing and other attachments, end-to-end encryption and serverless hosting are out of scope.

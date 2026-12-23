# 21 — Public readiness

The repository ends as a public, solo-maintained open-source project, in the style of the owner's other projects, that a stranger can understand, run and trust in a few minutes, and that shows no artifacts of how it was built.

## End state

- **Top level:** `README.md`, `CLAUDE.md`, `LICENSE` (MIT), `SECURITY.md`, `CHANGELOG.md`, `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `turbo.json`, `tsconfig.base.json`, `budgets.json`, `Dockerfile`, `docker-compose.yml`, `.env.example`, `eslint.config.mjs`, `.github/`, `apps/`, `packages/`, `dev/`, `docs/`, `scripts/`, `tests/`, and the usual dotfiles.
- **README**: one-paragraph pitch, link to the live demo, screenshots (phone and desktop, day and night), feature list, quick start (`docker run`, compose), deploying on any container host, connecting Supabase, the iOS Shortcut, backups, development in brief, licence and data attributions.
- **docs/**: `configuration.md` (generated), `deploy.md`, `import-export.md`, `api.md`, `privacy.md`, `development.md`.
- **Gone once it was built:** the documents that only served the building of it (the list of stages, the notes on how an agent worked through them, the agent's commands), wording in the spec that speaks of those stages (the spec stays, in the present tense, every acceptance box ticked naming its test), and every to-do marker.
- No personal data or host-specific detail: examples use `feed.example.com`; the real domain appears only as the demo link.

## Hygiene

The rules standards holds every repository to (no leftovers, large files, to-do markers, debug output, unexplained skips, unpinned Actions, dead links, or test files no suite runs), and Feed's own in `[hygiene]` of `tests/ci.toml`: no path of the machine it was written on, no `console.log`, no wording in the spec about stages of the build.

## Repository settings (owner)

Squash merge only, delete branches on merge, a ruleset on `main` requiring `ci / required` and linear history (applied by the shared standard's reconciler), private vulnerability reporting, the `preview` label.

## Acceptance criteria

- [x] The hygiene rules hold on every pull request. (standards' `hygiene` suite, which has its own tests)
- [x] Every docs link resolves (standards' `hygiene` suite)
- [x] A fresh clone builds and passes CI with only Node, pnpm and Docker installed. (Every run of `ci / required` is one: a hosted runner clones the repository and has nothing else.)
- [x] No release is tagged and no image is published: Feed is a website, deployed from `main` by whoever hosts it (the owner's decision, December 2026). `CHANGELOG.md` says what has changed.

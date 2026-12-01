# 21 — Public readiness

The repository ends as a public, solo-maintained open-source project, in the style of the owner's other projects, that a stranger can understand, run and trust in a few minutes, and that shows no artifacts of how it was built.

## End state

- **Top level:** `README.md`, `CLAUDE.md`, `LICENSE` (MIT), `SECURITY.md`, `CHANGELOG.md`, `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `turbo.json`, `tsconfig.base.json`, `budgets.json`, `Dockerfile`, `docker-compose.yml`, `.env.example`, `eslint.config.mjs`, `.github/`, `apps/`, `packages/`, `dev/`, `docs/`, `scripts/`, `tests/`, and the usual dotfiles.
- **README**: one-paragraph pitch, link to the live demo, screenshots (phone and desktop, day and night), feature list, quick start (`docker run`, compose), deploying with Dokploy and other container hosts, connecting Supabase, the iOS Shortcut, backups, development in brief, licence and data attributions.
- **docs/**: `configuration.md` (generated), `deploy.md`, `import-export.md`, `api.md`, `privacy.md`, `development.md`.
- **Gone at release:** `docs/milestones.md`, `docs/agent-workflow.md`, `.claude/`, milestone wording in the spec (specs stay, in the present tense, every acceptance box ticked naming its test), every to-do marker.
- No personal data or host-specific detail: examples use `feed.example.com`; the real domain appears only as the demo link.

## Hygiene (`scripts/check-hygiene.sh`)

The rules of the owner's other projects: `top-level`, `stray-file`, `large-file` (> 512 KB, except the lock file and the geocoder data), `binary` (only images, fonts, baked art and the geocoder data), `debug-output`, `todo-marker` (only `TODO(M<n>)`), `commented-out-code`, `skipped-test` (needs `reason:`), `unpinned-action`, `personal-data` (an email address outside `example.com`, a home directory path), `test-location` (a test file outside `tests/`). `--release` adds the end-state checks above: `release-leftover`, `unticked-box`, `milestone-wording`, and no to-do marker of any form. Each problem is printed as `✗ <rule>: <where>`.

## Repository settings (owner)

Squash merge only, delete branches on merge, a ruleset on `main` requiring `ci / required` and linear history (applied by the shared standard's reconciler), private vulnerability reporting, the `preview` label.

## Acceptance criteria

- [x] `check-hygiene.sh` (normal and `--release`) tested against a fixture repository that breaks each rule once. (`tests/unit/hygiene.test.ts`)
- [x] Every docs link resolves (link check in `static`). (`scripts/check-links.mjs`)
- [ ] A fresh clone builds and passes CI with only Node, pnpm and Docker installed.
- [ ] `v1.0.0` tagged, images published, release notes written.

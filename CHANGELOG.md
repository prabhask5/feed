# Changelog

Notable changes to Feed. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## Unreleased

### Added

- The workspace: a Next.js app and the packages it will be built from.
- A health endpoint at `/api/v1/health`.
- A demo page at `/demo` that shows the newest pages of an invented ten-year archive, generated in the browser.
- Demo-only mode (`FEED_DEMO_ONLY=true`), in which every page is the demo.
- A container image in two variants, `feed` and `feed-lite`, and a compose file.

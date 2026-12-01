# 20 — Dependencies

Every runtime dependency has a line here: what it is for, why not something smaller, and its size on the client. A dependency without a line fails review. Fewer is better; the client budget (spec 17) is the arbiter.

| Dependency                                     | Where                   | Why                                                          | Client cost       |
| ---------------------------------------------- | ----------------------- | ------------------------------------------------------------ | ----------------- |
| `next`, `react`, `react-dom`                   | web                     | App Router shells, the owner's other apps use it             | in budget         |
| `@supabase/supabase-js`, `@supabase/ssr`       | web, local              | Auth, PostgREST, Realtime; loaded lazily in the sync worker  | not in initial JS |
| `zod`                                          | shared (server, worker) | Schemas and OpenAPI; never in the main-thread initial bundle | 0 initial         |
| `idb` (or hand-written)                        | local                   | Typed IndexedDB promises                                     | ~1 KB             |
| `perfect-freehand`                             | ink                     | Pressure-sensitive stroke outlines (MIT)                     | ~2 KB, lazy       |
| A search index (`minisearch` or purpose-built) | local (worker)          | Prefix + fuzzy full-text                                     | worker only       |
| `argon2-browser` or `hash-wasm`                | local                   | Offline unlock verifier                                      | lazy, lock screen |
| `@node-rs/argon2`                              | server                  | Passcode hashing                                             | server            |
| `onnxruntime-node` + model                     | server (full image)     | Embeddings (spec 14)                                         | server            |
| `umap-js`                                      | server                  | Constellation layout                                         | server            |
| `web-push`                                     | server                  | Nudges                                                       | server            |
| `fflate`                                       | web (worker)            | Export zip                                                   | lazy              |

Data: GeoNames `cities500` (CC BY 4.0), Natural Earth (public domain), fonts (Fraunces, Shadows Into Light and Barlow Condensed, all OFL; listed in `apps/web/public/fonts/LICENSES.md`, taken from their `@fontsource` packages and cut down with `subset-font` by `pnpm fonts`).

Dev: TypeScript, ESLint (with `typescript-eslint`, `eslint-plugin-react-hooks`, `@next/eslint-plugin-next`, `globals`), Prettier, knip, Vitest, Playwright, `@axe-core/playwright` (the accessibility invariant), fake-indexeddb, Turborepo, esbuild, sharp (baking), `subset-font` and the three `@fontsource` packages (the typefaces), `fontkit` (the character widths of the reading face), svgo.

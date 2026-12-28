# 20 — Dependencies

Every runtime dependency has a line here: what it is for, and what it costs the device. A dependency without a line fails review. Fewer is better; the budget of the first page (spec 17) decides.

| Dependency                   | Where          | Why                                                                                                                                                                           | On the device            |
| ---------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| `next`, `react`, `react-dom` | web            | The page, the API and the server in one; the owner's other apps use them                                                                                                      | in the budget            |
| `@supabase/supabase-js`      | server         | Auth and PostgREST on the server. The device does not use it: sync is three calls over `fetch` and a small Realtime listener of Feed's own (`packages/local/src/supabase.ts`) | none                     |
| `zod`                        | shared, server | The API's schemas, and its OpenAPI document. Pages import only its types                                                                                                      | none                     |
| `@simplewebauthn/server`     | server         | Reads and checks what a browser gives for a passkey: CBOR, COSE keys, attestation and signatures, which are no place for code of one's own (MIT)                              | none                     |
| `hash-wasm`                  | server, web    | argon2id in WebAssembly: the passcode's hash on the server and the lock's check on the device. Not a native module, so one build serves every processor the image is made for | in the lock's worker     |
| `pg`                         | db, server     | The migration runner, and ending one device's session                                                                                                                         | none                     |
| `perfect-freehand`           | ink            | The outline of a drawn stroke, from its pressure (MIT)                                                                                                                        | ~2 KB, in the ink worker |

Written here instead of taken: the IndexedDB wrapper (`packages/local/src/idb.ts`, about 1 KB), the search index (`packages/shared/src/search`), the zip (`packages/shared/src/archive/zip.ts`), and everything that moves (`packages/press`), which uses the browser's own animations.

Data: GeoNames `cities500` (CC BY 4.0). Typefaces: Gloock, STIX Two Text, Libre Franklin and Grenze Gotisch, all OFL, listed in `apps/web/public/fonts/LICENSES.md`, taken from their Fontsource packages and cut down by `pnpm fonts` to the characters Feed sets.

Dev: TypeScript, ESLint (with `typescript-eslint`, `eslint-plugin-react-hooks`, `@next/eslint-plugin-next`, `globals`), Prettier, knip, Vitest, Playwright, `@axe-core/playwright`, `fake-indexeddb`, Turborepo, esbuild (the workers), `sharp` (icons and launch images), `subset-font` and `fontkit` (the typefaces).

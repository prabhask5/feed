// The shape of `/api/v1`: its errors, the body of every request and response as zod schemas,
// and the list of routes. The OpenAPI document is built from this list, and a test fails
// when a route file exists that is not in it. Pages import only the types from here: zod
// stays out of the first bundle.
import { z } from "zod";

export const ERROR_STATUS = {
  bad_request: 400,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  locked: 423,
  rate_limited: 429,
  internal_error: 500,
  upstream_error: 502,
  not_configured: 503,
} as const;
export type ErrorCode = keyof typeof ERROR_STATUS;

const errorCodes = Object.keys(ERROR_STATUS) as [ErrorCode, ...ErrorCode[]];

/** Every failure, from every route. */
export const errorSchema = z.object({
  error: z.object({
    code: z.enum([...errorCodes, "demo_only"]),
    message: z.string(),
    retry_after_seconds: z.number().int().optional(),
  }),
});
export type ApiErrorBody = z.infer<typeof errorSchema>;

const uuid = z.uuid();
const moment = z.iso.datetime({ offset: true });
const okSchema = z.object({ ok: z.literal(true) });

// ── health ─────────────────────────────────────────────────────────────────
const healthSchema = z.object({
  status: z.enum(["ok", "degraded"]),
  mode: z.enum(["journal", "demo"]),
  checks: z.record(z.string(), z.enum(["ok", "failing"])),
});

// ── setup ──────────────────────────────────────────────────────────────────
const passcodeShapeSchema = z.object({
  kind: z.enum(["digits", "phrase"]),
  length: z.number().int().nullable(),
});
export type PasscodeShape = z.infer<typeof passcodeShapeSchema>;

export const setupStateSchema = z.object({
  stage: z.enum(["connect", "database", "passcode", "complete"]),
  /** True when the saved configuration cannot be read with this `APP_SECRET`. */
  unreadable: z.boolean(),
  /** Which values the server's environment sets; the wizard shows those as fixed. */
  from_env: z.object({
    supabase_url: z.boolean(),
    anon_key: z.boolean(),
    service_role_key: z.boolean(),
    database_url: z.boolean(),
  }),
  /** How the sign-in screen draws itself. Null until a passcode exists. */
  passcode: passcodeShapeSchema.nullable(),
  /** Goes up each time a passcode is chosen: a device compares it with the one its own copy was made from. */
  passcode_version: z.number().int(),
});
export type SetupState = z.infer<typeof setupStateSchema>;

export const connectRequestSchema = z.object({
  supabase_url: z.string().trim().max(500).optional(),
  anon_key: z.string().trim().max(2000).optional(),
  service_role_key: z.string().trim().max(2000).optional(),
  database_url: z.string().trim().max(2000).optional(),
});
export type ConnectRequest = z.infer<typeof connectRequestSchema>;

const checkSchema = z.object({
  id: z.enum(["url", "auth", "rest", "service"]),
  label: z.string(),
  ok: z.boolean(),
  message: z.string(),
});
export const connectResponseSchema = z.object({
  ok: z.boolean(),
  checks: z.array(checkSchema),
  state: setupStateSchema,
});
export type ConnectResponse = z.infer<typeof connectResponseSchema>;

export const migrateResponseSchema = z.object({
  ok: z.boolean(),
  /** `manual`: there is no automatic way in, and the owner pastes the SQL. */
  method: z.enum(["connection", "pg-meta", "manual"]),
  applied: z.array(z.number().int()),
  schema_version: z.number().int(),
  latest_version: z.number().int(),
  message: z.string(),
  state: setupStateSchema,
});
export type MigrateResponse = z.infer<typeof migrateResponseSchema>;

export const createPasscodeRequestSchema = z.object({
  passcode: z.string().min(1).max(200),
  confirm: z.string().min(1).max(200),
});

// ── sign-in ────────────────────────────────────────────────────────────────
export const passcodeRequestSchema = z.object({
  passcode: z.string().min(1).max(200),
  device: z.object({
    name: z.string().trim().min(1).max(120),
    /** A browser is given its session in a cookie; a `client` is given its tokens, and keeps them. */
    kind: z.enum(["web", "pwa", "client"]),
  }),
});
export type PasscodeRequest = z.infer<typeof passcodeRequestSchema>;

/** A short-lived access token for the page to keep in memory. The refresh token stays in a cookie the page cannot read. */
export const sessionSchema = z.object({
  access_token: z.string(),
  /** Epoch seconds. */
  expires_at: z.number().int(),
  user_id: uuid,
  device_id: uuid.nullable(),
  /** Where the device syncs: the owner's Supabase and its public (anon) key. */
  supabase_url: z.string(),
  anon_key: z.string(),
});
export type Session = z.infer<typeof sessionSchema>;
/** What a client that is not a browser is given: the session, and the token that renews it. */
export const clientSessionSchema = sessionSchema.extend({
  /** Used once: `POST /auth/refresh` answers with the next. */
  refresh_token: z.string(),
});
export type ClientSession = z.infer<typeof clientSessionSchema>;
export const refreshRequestSchema = z.object({ refresh_token: z.string().min(1).max(4000) });

/** What a server says of itself to whoever asks (spec 22): enough for a client given only its address. */
export const instanceSchema = z.object({
  name: z.literal("Feed"),
  version: z.string(),
  api_version: z.literal(1),
  /** Whether setup is finished: there is a journal to sign in to. */
  configured: z.boolean(),
  stage: z.enum(["connect", "database", "passcode", "complete"]),
  /** How the passcode is entered: so many digits, or a phrase. Null before there is one. */
  passcode: passcodeShapeSchema.nullable(),
  /** The owner's Supabase and its public key, for a client that listens for changes. Null before setup. */
  supabase_url: z.string().nullable(),
  anon_key: z.string().nullable(),
  /** What this server can do. The owner's switches for each are in the settings. */
  features: z.object({ meaning: z.boolean(), push: z.boolean() }),
  /** For a browser that subscribes to the daily nudge. */
  vapid_public_key: z.string().nullable(),
  limits: z.object({
    thought_characters: z.number().int(),
    ops_per_push: z.number().int(),
    rows_per_pull: z.number().int(),
    import_bytes: z.number().int(),
  }),
});
export type Instance = z.infer<typeof instanceSchema>;

// ── keeping in step (spec 22) ──────────────────────────────────────────────
/** The operations of spec 06, as a device sends them. Each is checked by the database. */
export const pushRequestSchema = z.object({
  ops: z
    .array(z.looseObject({ op_id: uuid, kind: z.string().min(1).max(40) }))
    .min(1)
    .max(100),
});
export const pushResponseSchema = z.object({
  results: z.array(
    z.object({
      op_id: uuid,
      status: z.enum(["applied", "replayed", "refused"]),
      code: z.string().optional(),
      message: z.string().optional(),
    }),
  ),
});
export const pullQuerySchema = z.object({
  /** Everything that changed after this. Left out: the first sync, thoughts from the newest back. */
  since: z.coerce.number().int().min(0).optional(),
  /** The first sync's next page: the `next` of the page before. */
  before_written_at: moment.optional(),
  before_id: uuid.optional(),
  limit: z.coerce.number().int().min(1).max(2000).default(500),
});
/** A page of changes: rows of every kind, as the database has them. */
export const pullResponseSchema = z.looseObject({
  seq: z.number().int().optional(),
  more: z.boolean(),
  thoughts: z.array(z.looseObject({ id: uuid })).optional(),
  /** The first sync's next page, while there is more. */
  next: z.object({ before_written_at: moment, before_id: uuid }).optional(),
});

export const changePasscodeRequestSchema = z.object({
  current: z.string().min(1).max(200),
  passcode: z.string().min(1).max(200),
  confirm: z.string().min(1).max(200),
});

// ── devices and API tokens ─────────────────────────────────────────────────
const deviceSchema = z.object({
  id: uuid,
  name: z.string(),
  kind: z.enum(["web", "pwa", "client"]),
  last_seen_at: moment,
  created_at: moment,
  /** The device this request came from. */
  current: z.boolean(),
});
export const devicesSchema = z.object({ devices: z.array(deviceSchema) });
export type Device = z.infer<typeof deviceSchema>;

const tokenSchema = z.object({
  id: uuid,
  name: z.string(),
  /** The first characters of the token, to tell tokens apart. */
  hint: z.string(),
  last_used_at: moment.nullable(),
  created_at: moment,
});
export const tokensSchema = z.object({ tokens: z.array(tokenSchema) });
export const createTokenRequestSchema = z.object({ name: z.string().trim().min(1).max(120) });
/** The only time the token itself is sent. */
export const createdTokenSchema = tokenSchema.extend({ token: z.string() });
export type ApiToken = z.infer<typeof tokenSchema>;

// ── thoughts ───────────────────────────────────────────────────────────────
export const createThoughtRequestSchema = z.object({
  /** Sending the same id again changes nothing. Left out, the server makes one. */
  id: uuid.optional(),
  body: z.string().max(20_000),
  /** The moment it was written. Left out: now. */
  written_at: moment.optional(),
  /** The IANA time zone where it was written, which decides the page it belongs to. */
  tz: z.string().min(1).max(64),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  /** How near the fix was, in metres. */
  accuracy_m: z.number().min(0).max(100_000).optional(),
  /** A place the journal already has. */
  place_id: uuid.optional(),
  /** Or a place by name, made if its `id` is new. Its coordinates are the thought's when the thought has none. */
  where: z
    .object({
      id: uuid.optional(),
      name: z.string().trim().min(1).max(120),
      lat: z.number().min(-90).max(90).optional(),
      lng: z.number().min(-180).max(180).optional(),
    })
    .optional(),
  /** A drawing made with it (spec 09). With one, `body` may be empty. */
  sketch: z
    .object({
      id: uuid.optional(),
      aspect: z.enum(["square", "landscape", "portrait"]).default("square"),
      data: z.string().min(1).max(2_000_000),
    })
    .optional(),
  /** Or a drawing already sent with `POST /sketches`. */
  sketch_id: uuid.optional(),
  /** The thought this one answers. */
  reply_to: uuid.optional(),
  /** The prompt card it was written under. */
  prompt_id: z
    .string()
    .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, "Invalid id")
    .optional(),
  pinned: z.boolean().optional(),
  source: z.enum(["api", "shortcut", "app"]).optional(),
});
export type CreateThoughtRequest = z.infer<typeof createThoughtRequestSchema>;

export const thoughtSchema = z.object({
  id: uuid,
  body: z.string(),
  written_at: moment,
  tz: z.string(),
  local_date: z.iso.date(),
  lat: z.number().nullable(),
  lng: z.number().nullable(),
  accuracy_m: z.number().nullable(),
  place_id: uuid.nullable(),
  /** What the sky was doing, when weather is on and the server has asked: `{ t, code, wind }` or so. */
  weather: z.looseObject({}).nullable(),
  sketch_id: uuid.nullable(),
  reply_to: uuid.nullable(),
  prompt_id: z.string().nullable(),
  /** An edit made elsewhere at the same time lost to this one; its words are among the revisions. */
  edit_conflict: z.boolean(),
  pinned: z.boolean(),
  source: z.string(),
  revision: z.number().int(),
  tags: z.array(z.string()),
  created_at: moment,
  updated_at: moment,
  deleted_at: moment.nullable(),
});
export type ApiThought = z.infer<typeof thoughtSchema>;
export const THOUGHT_COLUMNS = Object.keys(thoughtSchema.shape).join(",");

/** What `GET /thoughts` may be asked, in its query. */
export const listThoughtsQuerySchema = z.object({
  /** Only what changed after this moment, oldest change first, with what went since. */
  updated_since: moment.optional(),
  /** Words to be found in the text. */
  q: z.string().min(1).max(200).optional(),
  tag: z.string().min(1).max(64).optional(),
  place_id: uuid.optional(),
  /** The first and the last day wanted: a thought's day is the one where it was written. */
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  /** One day: the same as `from` and `to` both. */
  day: z.iso.date().optional(),
  /** Only the pinned, or only the others. */
  pinned: z.enum(["true", "false"]).optional(),
  /** `sketch`: only thoughts with a drawing. */
  has: z.enum(["sketch"]).optional(),
  /** `true`: only thoughts that answer another, or are answered. */
  replies: z.enum(["true"]).optional(),
  /** `true`: what is in the trash, most lately thrown away first. */
  trash: z.enum(["true"]).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
  offset: z.coerce.number().int().min(0).default(0),
});
export type ListThoughtsQuery = z.infer<typeof listThoughtsQuerySchema>;
export const thoughtsSchema = z.object({
  thoughts: z.array(thoughtSchema),
  /** With `updated_since`: thoughts thrown away or purged since then. */
  deleted_ids: z.array(uuid),
  /** There are more: ask again with a larger `offset`. */
  more: z.boolean(),
});

export const editThoughtRequestSchema = z
  .object({
    body: z.string().max(20_000),
    written_at: moment,
    tz: z.string().min(1).max(64),
    pinned: z.boolean(),
  })
  .partial()
  .refine((changes) => Object.keys(changes).length > 0, "Send something to change.");
export type EditThoughtRequest = z.infer<typeof editThoughtRequestSchema>;

export const revisionsSchema = z.object({
  revisions: z.array(
    z.object({
      revision: z.number().int(),
      body: z.string(),
      written_at: moment,
      replaced_at: moment,
    }),
  ),
});

export const sketchSchema = z.object({
  id: uuid,
  aspect: z.enum(["square", "landscape", "portrait"]),
  /** Its strokes, as Feed keeps them (spec 09). */
  data: z.string(),
});

/** A card's id. The deck's own cards have ids made from their words, which are no version of UUID. */
export const promptId = z
  .string()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, "Invalid id");

export const createSketchRequestSchema = z.object({
  id: uuid.optional(),
  aspect: z.enum(["square", "landscape", "portrait"]).default("square"),
  data: z.string().min(1).max(2_000_000),
});
export const locateRequestSchema = z
  .object({
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
    accuracy_m: z.number().min(0).max(100_000).optional(),
    place_id: uuid.optional(),
  })
  .refine((at) => (at.lat === undefined) === (at.lng === undefined), "Send both lat and lng.")
  .refine((at) => at.lat !== undefined || at.place_id !== undefined, "Send where.");
export const threadSchema = z.object({
  /** The thoughts this one answers, from the first; then itself; then what answers it, oldest first. */
  thoughts: z.array(z.lazy(() => thoughtSchema)),
});
export const createPlaceRequestSchema = z.object({
  id: uuid.optional(),
  name: z.string().trim().min(1).max(120),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
});

// ── reading: search, the doorways, the almanac (spec 22) ───────────────────
const day = z.iso.date();
export const searchQuerySchema = z.object({
  /** In the query language of spec 11: words, "phrases", -not, #tags, at:, on:, before:, has: and the rest. */
  q: z.string().max(500).default(""),
  order: z.enum(["newest", "oldest", "best"]).default("newest"),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  /** `true`: also when the thoughts that answer were written. */
  when: z.enum(["true"]).optional(),
});
const whenSchema = z.object({
  total: z.number().int(),
  /** For each hour on the clock, 0 to 23. */
  hours: z.array(z.number().int()),
  /** For each day of the week, Monday first. */
  weekdays: z.array(z.number().int()),
  /** Each month that has any, `YYYY-MM`, with how many. */
  months: z.array(z.tuple([z.string(), z.number().int()])),
  first: z.string().nullable(),
  last: z.string().nullable(),
});
export const searchResponseSchema = z.object({
  /** How many thoughts answer; `thoughts` is the first `limit` of them. */
  total: z.number().int(),
  thoughts: z.array(z.lazy(() => thoughtSchema)),
  /** For each thought, the stretches of its text that answer the query, as [start, end). */
  marks: z.array(z.array(z.tuple([z.number().int(), z.number().int()]))),
  /** How many in each year, for the histogram. */
  per_year: z.array(z.tuple([z.number().int(), z.number().int()])),
  when: whenSchema.optional(),
});
export const clockQuerySchema = z.object({ q: z.string().max(500).default("") });
export const clockResponseSchema = whenSchema;
const contentsLine = z.object({
  name: z.string(),
  count: z.number().int(),
  days: z.array(z.string()),
  more: z.number().int(),
});
export const contentsResponseSchema = z.object({
  tags: z.array(contentsLine),
  places: z.array(contentsLine),
});
/** The date on the asker's own clock: the server does not know what day it is where they are. */
export const todayQuerySchema = z.object({ date: day });
export const todayResponseSchema = z.object({
  years: z.array(
    z.object({ year: z.number().int(), thoughts: z.array(z.lazy(() => thoughtSchema)) }),
  ),
});
export const riffleQuerySchema = z.object({
  seed: z.coerce
    .number()
    .int()
    .min(0)
    .max(2 ** 31),
  date: day,
});
export const riffleResponseSchema = z.object({ thought: z.lazy(() => thoughtSchema).nullable() });
export const threadsResponseSchema = z.object({
  threads: z.array(z.array(z.lazy(() => thoughtSchema))),
});
/** The figures of spec 12, as the app works them out. */
export const almanacResponseSchema = z.looseObject({
  years: z.array(z.tuple([z.number().int(), z.number().int()])),
  thoughts: z.number().int(),
  words: z.number().int(),
});
export const almanacYearResponseSchema = z.object({
  year: z.looseObject({ year: z.number().int(), thoughts: z.number().int() }),
  /** The words that were this year's more than any other's, with how much more. */
  defining: z.array(z.unknown()),
  new_places: z.array(z.looseObject({ name: z.string(), count: z.number().int() })),
});

/** Every setting of the journal (specs 05, 10, 13, 14, 16). */
export const settingsSchema = z.object({
  theme: z.enum(["system", "day", "night"]),
  /** Seconds in the background before the lock returns. 0: at once. Null: never. */
  lock_after_s: z.union([z.literal(0), z.literal(60), z.literal(300), z.literal(3600)]).nullable(),
  place: z.boolean(),
  place_refine: z.boolean(),
  weather: z.boolean(),
  nudges: z.boolean(),
  meaning: z.boolean(),
  /** When a prompt card is shown: never, when asked for, or each day. */
  prompts: z.string(),
  /** The hours between which a nudge may come, and on which days of the week (0 is Sunday). */
  nudge_from: z.number().int().min(0).max(23),
  nudge_to: z.number().int().min(1).max(24),
  nudge_days: z.array(z.number().int().min(0).max(6)),
  nudge_tz: z.string(),
});
export type ApiSettings = z.infer<typeof settingsSchema>;
export const settingsPatchSchema = settingsSchema
  .partial()
  .refine((changes) => Object.keys(changes).length > 0, "Send something to change.");

export const promptSchema = z.object({
  id: z.string(),
  text: z.string(),
  /** One of the deck that comes with Feed, or the owner's own. */
  builtin: z.boolean(),
  /** Put away: not drawn any more. */
  retired: z.boolean(),
});
export const promptsSchema = z.object({ prompts: z.array(promptSchema) });
export const createPromptRequestSchema = z.object({
  id: uuid.optional(),
  text: z.string().trim().min(1).max(300),
});

export const placeSchema = z.object({
  id: uuid,
  name: z.string(),
  lat: z.number().nullable(),
  lng: z.number().nullable(),
  source: z.string(),
});
export const placesSchema = z.object({
  places: z.array(placeSchema.extend({ thoughts: z.number().int() })),
});
export const renamePlaceRequestSchema = z.object({ name: z.string().trim().min(1).max(200) });

export const importRequestSchema = z.object({
  format: z.enum(["feed", "markdown", "csv", "dayone", "notes"]),
  /** The file's text: `thoughts.jsonl` for `feed`. */
  text: z.string(),
  /** `sketches.jsonl` of a Feed export, for the sketches its thoughts carry. */
  sketches: z.string().optional(),
  /** The time zone of dates that name none. */
  tz: z.string().min(1).max(64),
  /** The day of text that names none. Left out: today. */
  date: z.iso.date().optional(),
});
export type ImportRequest = z.infer<typeof importRequestSchema>;
export const importResponseSchema = z.object({
  added: z.number().int(),
  already: z.number().int(),
  problems: z.array(z.string()),
});

// ── meaning ────────────────────────────────────────────────────────────────
export const meaningStatusSchema = z.object({
  /** The owner's switch. */
  on: z.boolean(),
  /** Whether this server can read thoughts by meaning at all. */
  available: z.boolean(),
  reason: z.enum(["no-model", "no-pgvector"]).optional(),
  model: z.string().optional(),
  /** Thoughts with words, and how many of them the model has read. */
  thoughts: z.number().int(),
  embedded: z.number().int(),
  /** Whether the model is in the server's memory now. Off, it never is. */
  loaded: z.boolean(),
});
export type MeaningStatus = z.infer<typeof meaningStatusSchema>;
/** Thoughts by nearness of meaning, nearest first: 0 is the same, 1 has nothing in common. */
export const nearSchema = z.object({
  near: z.array(z.object({ id: uuid, distance: z.number() })),
});
export const searchMeaningRequestSchema = z.object({
  q: z.string().trim().min(1).max(2000),
  k: z.number().int().min(1).max(100).default(30),
});

// ── push ───────────────────────────────────────────────────────────────────
export const pushKeySchema = z.object({
  /** The server's VAPID public key, as `pushManager.subscribe` wants it. */
  key: z.string(),
});
/** A browser's push subscription, as `PushSubscription.toJSON()` gives it. */
export const pushSubscriptionSchema = z.object({
  endpoint: z.url({ protocol: /^https$/ }).max(2000),
  keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
});
export const pushUnsubscribeSchema = z.object({ endpoint: z.string().max(2000) });

// ── the routes ─────────────────────────────────────────────────────────────
export interface Route {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** Below `/api/v1`, with `{name}` for a parameter. */
  path: string;
  summary: string;
  /**
   * `none`: anyone. `setup`: anyone until setup is finished, then the owner. `cookie`: the
   * browser's session cookie. `owner`: a bearer token, the owner's session or an API token.
   */
  auth: "none" | "setup" | "cookie" | "owner";
  request?: z.ZodType;
  /** What a GET may be asked in its query. */
  query?: z.ZodObject;
  /** Left out when the answer is not JSON. */
  response?: z.ZodType;
  status?: 200 | 201;
}

export const ROUTES: readonly Route[] = [
  {
    method: "GET",
    path: "/health",
    summary: "Whether the instance is well.",
    auth: "none",
    response: healthSchema,
  },
  { method: "GET", path: "/openapi.json", summary: "This document.", auth: "none" },
  {
    method: "GET",
    path: "/instance",
    summary:
      "What this server is, whether it is set up, how its passcode is entered, what it can do.",
    auth: "none",
    response: instanceSchema,
  },
  {
    method: "POST",
    path: "/sync/push",
    summary: "Apply a batch of operations, each once however often it is sent.",
    auth: "owner",
    request: pushRequestSchema,
    response: pushResponseSchema,
  },
  {
    method: "GET",
    path: "/sync/pull",
    summary: "Every row that changed after a seq; or, with none, the first sync a page at a time.",
    auth: "owner",
    query: pullQuerySchema,
    response: pullResponseSchema,
  },
  {
    method: "GET",
    path: "/setup/state",
    summary: "How far setup has come, and how the sign-in screen draws itself.",
    auth: "none",
    response: setupStateSchema,
  },
  {
    method: "POST",
    path: "/setup/connect",
    summary: "Check a Supabase connection and save it.",
    auth: "setup",
    request: connectRequestSchema,
    response: connectResponseSchema,
  },
  {
    method: "POST",
    path: "/setup/migrate",
    summary: "Bring the database up to date, or check that it is.",
    auth: "setup",
    response: migrateResponseSchema,
  },
  {
    method: "GET",
    path: "/setup/sql",
    summary: "The whole schema as SQL, to paste into a SQL editor.",
    auth: "setup",
  },
  {
    method: "POST",
    path: "/setup/passcode",
    summary: "Choose the passcode: at the end of setup, or after RESET_PASSCODE.",
    auth: "none",
    request: createPasscodeRequestSchema,
    response: okSchema,
  },
  {
    method: "POST",
    path: "/auth/passcode",
    summary: "Sign in with the passcode.",
    auth: "none",
    request: passcodeRequestSchema,
    response: sessionSchema,
  },
  {
    method: "POST",
    path: "/auth/refresh",
    summary:
      "A new access token and refresh token for a client that keeps its own. The old refresh token is spent.",
    auth: "none",
    request: refreshRequestSchema,
    response: clientSessionSchema,
  },
  {
    method: "GET",
    path: "/auth/session",
    summary: "A fresh access token for the signed-in browser.",
    auth: "cookie",
    response: sessionSchema,
  },
  {
    method: "POST",
    path: "/auth/signout",
    summary: "Sign this browser out.",
    auth: "cookie",
    response: okSchema,
  },
  {
    method: "POST",
    path: "/auth/signout-everywhere",
    summary: "Sign every device out and re-key the owner.",
    auth: "owner",
    response: okSchema,
  },
  {
    method: "POST",
    path: "/auth/passcode/change",
    summary: "Change the passcode.",
    auth: "owner",
    request: changePasscodeRequestSchema,
    response: okSchema,
  },
  {
    method: "GET",
    path: "/devices",
    summary: "The devices that are signed in.",
    auth: "owner",
    response: devicesSchema,
  },
  {
    method: "DELETE",
    path: "/devices/{id}",
    summary: "Sign one device out.",
    auth: "owner",
    response: okSchema,
  },
  {
    method: "GET",
    path: "/tokens",
    summary: "The API tokens, without the tokens themselves.",
    auth: "owner",
    response: tokensSchema,
  },
  {
    method: "POST",
    path: "/tokens",
    summary: "Make an API token. It is shown this once.",
    auth: "owner",
    request: createTokenRequestSchema,
    response: createdTokenSchema,
    status: 201,
  },
  {
    method: "DELETE",
    path: "/tokens/{id}",
    summary: "Revoke an API token.",
    auth: "owner",
    response: okSchema,
  },
  {
    method: "GET",
    path: "/meaning",
    summary: "Whether thoughts can be found by meaning here, and how far the reading has come.",
    auth: "owner",
    response: meaningStatusSchema,
  },
  {
    method: "POST",
    path: "/meaning/read",
    summary: "Begin reading the thoughts not yet read, now, instead of within the minute.",
    auth: "owner",
    response: okSchema,
  },
  {
    method: "GET",
    path: "/meaning/map",
    summary:
      "The constellation: every placed thought as 22 bytes (id, x, y, day), for a device to keep.",
    auth: "owner",
  },
  {
    method: "GET",
    path: "/thoughts/{id}/related",
    summary: "The thoughts nearest in meaning to one thought, from other days.",
    auth: "owner",
    query: z.object({ k: z.coerce.number().int().min(1).max(50).default(8) }),
    response: nearSchema,
  },
  {
    method: "POST",
    path: "/search/meaning",
    summary: "The thoughts nearest in meaning to some words. The words are read on this server.",
    auth: "owner",
    request: searchMeaningRequestSchema,
    response: nearSchema,
  },
  {
    method: "GET",
    path: "/push/key",
    summary: "The key a browser subscribes to this server's pushes with.",
    auth: "owner",
    response: pushKeySchema,
  },
  {
    method: "POST",
    path: "/push/subscription",
    summary: "Keep this browser's push subscription, for the day's nudge.",
    auth: "owner",
    request: pushSubscriptionSchema,
    response: okSchema,
  },
  {
    method: "DELETE",
    path: "/push/subscription",
    summary: "Forget a push subscription.",
    auth: "owner",
    request: pushUnsubscribeSchema,
    response: okSchema,
  },
  {
    method: "POST",
    path: "/thoughts",
    summary: "Write a thought. Sending the same id again changes nothing.",
    auth: "owner",
    request: createThoughtRequestSchema,
    response: thoughtSchema,
    status: 201,
  },
  {
    method: "GET",
    path: "/thoughts",
    summary: "Thoughts, newest first; or, with updated_since, what changed and what went.",
    auth: "owner",
    query: listThoughtsQuerySchema,
    response: thoughtsSchema,
  },
  {
    method: "GET",
    path: "/thoughts/{id}",
    summary: "One thought.",
    auth: "owner",
    response: thoughtSchema,
  },
  {
    method: "PATCH",
    path: "/thoughts/{id}",
    summary: "Change a thought, or pin it. The version before is kept.",
    auth: "owner",
    request: editThoughtRequestSchema,
    response: thoughtSchema,
  },
  {
    method: "DELETE",
    path: "/thoughts/{id}",
    summary:
      "Throw a thought away: into the trash, where it stays for thirty days. With for_good=true, one already in the trash is deleted for good.",
    auth: "owner",
    query: z.object({ for_good: z.enum(["true"]).optional() }),
    response: okSchema,
  },
  {
    method: "POST",
    path: "/thoughts/{id}/restore",
    summary: "Take a thought back out of the trash.",
    auth: "owner",
    response: thoughtSchema,
  },
  {
    method: "GET",
    path: "/thoughts/{id}/thread",
    summary: "A thought with what it answers before it and what answers it after.",
    auth: "owner",
    response: threadSchema,
  },
  {
    method: "PUT",
    path: "/thoughts/{id}/location",
    summary: "Say where a thought with no place was written.",
    auth: "owner",
    request: locateRequestSchema,
    response: thoughtSchema,
  },
  {
    method: "DELETE",
    path: "/thoughts/{id}/location",
    summary: "Forget where a thought was written. Its place's name stays.",
    auth: "owner",
    response: thoughtSchema,
  },
  {
    method: "POST",
    path: "/sketches",
    summary:
      "Keep a drawing, to be named by a thought's sketch_id. The same id again changes nothing.",
    auth: "owner",
    request: createSketchRequestSchema,
    response: sketchSchema,
  },
  {
    method: "POST",
    path: "/places",
    summary: "Make a place. The same id again changes nothing.",
    auth: "owner",
    request: createPlaceRequestSchema,
    response: placeSchema,
  },
  {
    method: "DELETE",
    path: "/places/{id}/location",
    summary: "Forget where a place is, and where each thought there was written. The name stays.",
    auth: "owner",
    response: placeSchema,
  },
  {
    method: "GET",
    path: "/search",
    summary: "Search in the whole query language, by the index the app itself uses.",
    auth: "owner",
    query: searchQuerySchema,
    response: searchResponseSchema,
  },
  {
    method: "GET",
    path: "/explore/today",
    summary:
      "On this day: the thoughts of a date in each earlier year, the most recent year first.",
    auth: "owner",
    query: todayQuerySchema,
    response: todayResponseSchema,
  },
  {
    method: "GET",
    path: "/explore/riffle",
    summary: "A thought at random, the older the likelier. The same seed draws the same thought.",
    auth: "owner",
    query: riffleQuerySchema,
    response: riffleResponseSchema,
  },
  {
    method: "GET",
    path: "/explore/clock",
    summary: "When thoughts were written: by hour, weekday and month, of all or of what answers q.",
    auth: "owner",
    query: clockQuerySchema,
    response: clockResponseSchema,
  },
  {
    method: "GET",
    path: "/explore/index",
    summary: "The back-of-the-book index: every tag and place, with its days.",
    auth: "owner",
    response: contentsResponseSchema,
  },
  {
    method: "GET",
    path: "/explore/threads",
    summary: "The chains of thoughts that answer earlier ones, the longest first.",
    auth: "owner",
    response: threadsResponseSchema,
  },
  {
    method: "GET",
    path: "/almanac",
    summary: "What the life adds up to.",
    auth: "owner",
    response: almanacResponseSchema,
  },
  {
    method: "GET",
    path: "/almanac/{year}",
    summary: "One year's book: its figures, the words that were its own, the places new in it.",
    auth: "owner",
    response: almanacYearResponseSchema,
  },
  {
    method: "GET",
    path: "/settings",
    summary: "Every setting of the journal.",
    auth: "owner",
    response: settingsSchema,
  },
  {
    method: "PATCH",
    path: "/settings",
    summary: "Change settings: only what is named.",
    auth: "owner",
    request: settingsPatchSchema,
    response: settingsSchema,
  },
  {
    method: "GET",
    path: "/prompts",
    summary:
      "The prompt cards: the deck that comes with Feed and the owner's own, with which are put away.",
    auth: "owner",
    response: promptsSchema,
  },
  {
    method: "POST",
    path: "/prompts",
    summary: "Add a card of the owner's own.",
    auth: "owner",
    request: createPromptRequestSchema,
    response: promptSchema,
  },
  {
    method: "PUT",
    path: "/prompts/{id}/retired",
    summary: "Put a card away.",
    auth: "owner",
    response: promptSchema,
  },
  {
    method: "DELETE",
    path: "/prompts/{id}/retired",
    summary: "Bring a card back.",
    auth: "owner",
    response: promptSchema,
  },
  {
    method: "GET",
    path: "/thoughts/{id}/revisions",
    summary: "The earlier versions of a thought, oldest first.",
    auth: "owner",
    response: revisionsSchema,
  },
  {
    method: "GET",
    path: "/sketches/{id}",
    summary: "A sketch: its strokes, or with format=svg, a drawing.",
    auth: "owner",
    query: z.object({ format: z.enum(["json", "svg"]).optional() }),
    response: sketchSchema,
  },
  {
    method: "GET",
    path: "/places",
    summary: "Every place, with how many thoughts were written there.",
    auth: "owner",
    response: placesSchema,
  },
  {
    method: "PATCH",
    path: "/places/{id}",
    summary: "Give a place the owner's own name.",
    auth: "owner",
    request: renamePlaceRequestSchema,
    response: placeSchema,
  },
  {
    method: "GET",
    path: "/export",
    summary: "The whole journal as one zip of plain files.",
    auth: "owner",
  },
  {
    method: "POST",
    path: "/import",
    summary: "Bring thoughts in from a file's text. The same file twice adds nothing.",
    auth: "owner",
    request: importRequestSchema,
    response: importResponseSchema,
  },
];

/** The OpenAPI 3.1 document served at `/api/v1/openapi.json`. */
export function openApiDocument(version: string): Record<string, unknown> {
  const paths: Record<string, Record<string, unknown>> = {};
  const json = (schema: z.ZodType) => ({
    "application/json": { schema: z.toJSONSchema(schema, { io: "input" }) },
  });
  const failure = {
    description: "A failure, in the envelope every route uses.",
    content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } },
  };
  for (const route of ROUTES) {
    const asked = route.query
      ? (z.toJSONSchema(route.query, { io: "input" }) as {
          properties?: Record<string, unknown>;
          required?: string[];
        })
      : undefined;
    const parameters = [
      ...[...route.path.matchAll(/\{(\w+)\}/g)].map((m) => ({
        name: m[1],
        in: "path",
        required: true,
        schema: { type: "string", format: "uuid" },
      })),
      ...Object.entries(asked?.properties ?? {}).map(([name, schema]) => ({
        name,
        in: "query",
        required: asked?.required?.includes(name) ?? false,
        schema,
      })),
    ];
    (paths[route.path] ??= {})[route.method.toLowerCase()] = {
      summary: route.summary,
      ...(parameters.length ? { parameters } : {}),
      ...(route.auth === "owner" ? { security: [{ bearer: [] }] } : {}),
      ...(route.auth === "cookie" ? { security: [{ cookie: [] }] } : {}),
      ...(route.request ? { requestBody: { required: true, content: json(route.request) } } : {}),
      responses: {
        [route.status ?? 200]: route.response
          ? { description: "Done.", content: json(route.response) }
          : { description: "Done." },
        default: failure,
      },
    };
  }
  return {
    openapi: "3.1.0",
    info: {
      title: "Feed",
      version,
      description:
        "The API of one Feed instance. Send `Authorization: Bearer <token>` with an API token made in Settings. A request over a limit is answered 429 with `Retry-After`.",
    },
    servers: [{ url: "/api/v1" }],
    paths,
    components: {
      schemas: { Error: z.toJSONSchema(errorSchema) },
      securitySchemes: {
        bearer: { type: "http", scheme: "bearer" },
        cookie: { type: "apiKey", in: "cookie", name: "fd-auth" },
      },
    },
  };
}

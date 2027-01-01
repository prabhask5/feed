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
  // An API token that asks for what the passcode has to come with.
  needs_proof: 403,
  wrong_passcode: 403,
  wait: 429,
} as const;
export type ErrorCode = keyof typeof ERROR_STATUS;

const errorCodes = Object.keys(ERROR_STATUS) as [ErrorCode, ...ErrorCode[]];

/** Every failure, from every route. */
export const errorSchema = z.object({
  error: z.object({
    code: z.enum([...errorCodes, "demo_only"]),
    message: z.string(),
    retry_after_seconds: z.number().int().optional(),
    /** With `wait`: whether this passcode was looked at and was wrong. */
    wrong: z.boolean().optional(),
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
  /** `phrase`: from before passcodes were digits only. It is taken once more, and one is chosen then. */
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
  /** How many digits the passcode has, so that its page can draw itself. Null until there is one. */
  passcode: passcodeShapeSchema.nullable(),
  /** Goes up each time a passcode is chosen: a device compares it with the one its own copy was made from. */
  passcode_version: z.number().int(),
  /** The ids of the passkeys for this address. They open nothing by themselves. */
  passkeys: z.array(z.string()),
});
export type SetupState = z.infer<typeof setupStateSchema>;

export const connectRequestSchema = z.object({
  supabase_url: z.string().trim().max(500).optional(),
  anon_key: z.string().trim().max(2000).optional(),
  service_role_key: z.string().trim().max(2000).optional(),
  database_url: z.string().trim().max(2000).optional(),
});
export type ConnectRequest = z.infer<typeof connectRequestSchema>;

/** One thing of the connection, looked at by itself as its field is left. */
const FIELDS = ["supabase_url", "anon_key", "service_role_key", "database_url"] as const;
export const checkFieldRequestSchema = z.object({
  field: z.enum(FIELDS),
  supabase_url: z.string().trim().max(500).optional(),
  anon_key: z.string().trim().max(2000).optional(),
  service_role_key: z.string().trim().max(2000).optional(),
  database_url: z.string().trim().max(1000).optional(),
});
export type CheckFieldRequest = z.infer<typeof checkFieldRequestSchema>;
export const fieldCheckSchema = z.object({
  /** Null: it cannot be told yet, since it takes an address that answers. */
  ok: z.boolean().nullable(),
  message: z.string(),
});
export type FieldCheck = z.infer<typeof fieldCheckSchema>;

const checkSchema = z.object({
  id: z.enum(["url", "auth", "rest", "service", "live"]),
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

/** Six to twelve digits. */
const newPasscode = z.string().regex(/^\d{6,12}$/, "A passcode is six to twelve digits.");
export const createPasscodeRequestSchema = z.object({
  passcode: newPasscode,
  confirm: z.string().min(1).max(200),
});

// ── sign-in ────────────────────────────────────────────────────────────────
const signingIn = z.object({
  name: z.string().trim().min(1).max(120),
  /** A browser is given its session in a cookie; a `client` is given its tokens, and keeps them. */
  kind: z.enum(["web", "pwa", "client"]),
});
export const passcodeRequestSchema = z.object({
  passcode: z.string().min(1).max(200),
  device: signingIn,
});
export type PasscodeRequest = z.infer<typeof passcodeRequestSchema>;

/** What a browser gave for its passkey: a `PublicKeyCredential` as JSON. The server's library reads it. */
const credentialSchema = z.looseObject({ id: z.string().min(1).max(2000) });
export const passkeyRequestSchema = z.object({ response: credentialSchema, device: signingIn });
export type PasskeyRequest = z.infer<typeof passkeyRequestSchema>;
/** The options to give to `navigator.credentials`, as JSON. */
const passkeyOptionsSchema = z.looseObject({ challenge: z.string() });
export const addPasskeyRequestSchema = z.object({
  response: credentialSchema,
  /** What it is called in the list, such as "This iPhone". */
  name: z.string().trim().min(1).max(120),
});
export type AddPasskeyRequest = z.infer<typeof addPasskeyRequestSchema>;
const passkeySchema = z.object({
  id: z.string(),
  name: z.string(),
  /** The address it was made at. It works nowhere else. */
  host: z.string(),
  created_at: moment,
  last_used_at: moment.nullable(),
});
export type Passkey = z.infer<typeof passkeySchema>;
export const passkeysSchema = z.object({ passkeys: z.array(passkeySchema) });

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
  /** What an API token may send as a `proof`, for what a token alone may not. */
  proof: z.array(z.string()),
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
export const changePasscodeRequestSchema = z.object({
  current: z.string().min(1).max(200),
  passcode: newPasscode,
  confirm: z.string().min(1).max(200),
});
/** As the document says it: which of the two says the passcode there is. */
const describedChange = changePasscodeRequestSchema.extend({
  current: changePasscodeRequestSchema.shape.current
    .optional()
    .describe("Needed with a session. With an API token the `proof` says it"),
});
/** The same with an API token: the passcode there is comes as the proof. */
export const newPasscodeRequestSchema = changePasscodeRequestSchema.omit({ current: true });

/**
 * The passcode beside an API token, in the body of the request that needs it, each time. The server
 * takes it out before anything else reads the body (`proven`).
 */
const proofSchema = z.object({
  proof: z
    .object({ passcode: z.string().describe("The passcode of the web app, as it was typed") })
    .optional()
    .describe("Needed with an API token, and with nothing else"),
});

// ── the connection to Supabase (spec 24) ───────────────────────────────────
export const connectionSchema = z.object({
  supabase_url: z.string(),
  /** Whether it answers this server. */
  reachable: z.boolean(),
  answered_ms: z.number().int().nullable(),
  /** The version of Feed's tables there. Null when there are none, or it does not answer. */
  schema_version: z.number().int().nullable(),
  latest_version: z.number().int(),
  /** How its tables are brought up to date: over Postgres, through pg-meta, or by the owner. */
  updates: z.enum(["connection", "pg-meta", "manual"]),
  /** Where the key is from that the saved configuration is locked with. */
  secret_from: z.enum(["env", "file"]),
  /** `RESET_PASSCODE` is still set, and would clear the passcode at the next start. */
  reset_passcode_set: z.boolean(),
});
export type Connection = z.infer<typeof connectionSchema>;
export const connectionTestSchema = z.object({ ok: z.boolean(), checks: z.array(checkSchema) });
export type ConnectionTest = z.infer<typeof connectionTestSchema>;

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
  /** The token that asks. */
  current: z.literal(true).optional(),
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
  /** It leads its day, whatever comes after it. */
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
  /** The drawing it carries, made in an earlier Feed (`GET /sketches/{id}`). */
  sketch_id: uuid.nullable(),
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

export const locateRequestSchema = z
  .object({
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
    accuracy_m: z.number().min(0).max(100_000).optional(),
    place_id: uuid.optional(),
  })
  .refine((at) => (at.lat === undefined) === (at.lng === undefined), "Send both lat and lng.")
  .refine((at) => at.lat !== undefined || at.place_id !== undefined, "Send where.");
export const createPlaceRequestSchema = z.object({
  id: uuid.optional(),
  name: z.string().trim().min(1).max(120),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
});

// ── reading: search, a day's paper, the back page (specs 22 and 23) ────────
export const searchQuerySchema = z.object({
  /** In the query language of spec 11: words, "phrases", -not, #tags, at:, on:, before:, has: and the rest. */
  q: z.string().max(500).default(""),
  order: z.enum(["newest", "oldest", "best"]).default("newest"),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
export const searchResponseSchema = z.object({
  /** How many thoughts answer; `thoughts` is the first `limit` of them. */
  total: z.number().int(),
  thoughts: z.array(z.lazy(() => thoughtSchema)),
  /** For each thought, the stretches of its text that answer the query, as [start, end). */
  marks: z.array(z.array(z.tuple([z.number().int(), z.number().int()]))),
  /** How many in each year, for the histogram. */
  per_year: z.array(z.tuple([z.number().int(), z.number().int()])),
});
const paperStorySchema = z.object({
  thought: z.lazy(() => thoughtSchema),
  /** The name of its place. */
  place: z.string().nullable(),
  /** Minutes after midnight, on the clock where it was written. */
  minutes: z.number().int(),
  /** Its first sentence, when it is short enough to be set large, and in what size; and the rest. */
  headline: z.object({ text: z.string(), size: z.number().int() }).nullable(),
  story: z.string(),
});
/** A day as the app lays it out (spec 23): the same function decides, so a paper is the same everywhere. */
export const paperSchema = z.object({
  day: z.iso.date(),
  thoughts: z.number().int(),
  lead: paperStorySchema.nullable(),
  /** The stories set in full: one column, or two of about a height. */
  columns: z.array(z.array(paperStorySchema)),
  /** The rest, a line each. */
  brief: z.array(paperStorySchema),
  /** What the picture over the lead is of. Null on a day with nothing in it. */
  picture: z
    .object({
      hour: z.number(),
      /** The moon's phase: 0 new, 0.5 full. */
      moon: z.number(),
      sky: z.enum(["clear", "cloud", "rain", "snow"]),
      ground: z.enum(["roofs", "towers", "train", "shop", "trees"]),
      seed: z.string(),
    })
    .nullable(),
  /** The nearest days before and after it that have a paper. */
  before: z.object({ day: z.iso.date(), thoughts: z.number().int() }).nullable(),
  after: z.iso.date().nullable(),
});
export type ApiPaper = z.infer<typeof paperSchema>;

/** The date on the asker's own clock: the server does not know what day it is where they are. */
export const backPageQuerySchema = z.object({ today: z.iso.date() });
export const backPageSchema = z.object({
  year: z.number().int(),
  thoughts: z.number().int(),
  /** Days with a thought in them. */
  written: z.number().int(),
  /** A square a day, from 1 January to the last day of the year or to today: `#` written, `.` quiet. */
  squares: z.string(),
  /** Three clues, chosen by the date; none while there are fewer than ten thoughts. */
  clues: z.array(
    z.object({ kind: z.string(), clue: z.string(), answer: z.string(), note: z.string() }),
  ),
  /** The nearest year before it with a thought in it. */
  before: z.number().int().nullable(),
});
export type ApiBackPage = z.infer<typeof backPageSchema>;

/** Every setting of the journal (specs 05 and 10). */
export const settingsSchema = z.object({
  theme: z.enum(["system", "day", "night"]),
  /** Seconds in the background before the lock returns. 0: at once. Null: never. */
  lock_after_s: z.union([z.literal(0), z.literal(60), z.literal(300), z.literal(3600)]).nullable(),
  place: z.boolean(),
  place_refine: z.boolean(),
  weather: z.boolean(),
});
export type ApiSettings = z.infer<typeof settingsSchema>;
export const settingsPatchSchema = settingsSchema
  .partial()
  .refine((changes) => Object.keys(changes).length > 0, "Send something to change.");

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

// ── keeping in step: what is sent, and what comes (spec 22) ────────────────
const operation = <Kind extends string, Shape extends z.ZodRawShape>(
  kind: Kind,
  what: string,
  shape: Shape,
) => z.object({ op_id: uuid, kind: z.literal(kind), ...shape }).describe(what);
const spot = { lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) };

/** Every kind of operation, for whoever writes a client. The database is what checks them. */
export const operationSchema = z.discriminatedUnion("kind", [
  operation("thought.create", "A new thought.", {
    thought: z.object({
      id: uuid.describe("Made on the device: UUIDv7, so that ids sort as the thoughts do."),
      body: z.string().min(1).max(20_000),
      written_at: moment,
      tz: z.string().describe("The IANA time zone where it was written: it decides the day."),
      lat: spot.lat.nullable().optional(),
      lng: spot.lng.nullable().optional(),
      accuracy_m: z.number().nullable().optional(),
      place_id: uuid.nullable().optional(),
      pinned: z.boolean().optional(),
      source: z.string().optional().describe("Where it was written: `app` when left out."),
    }),
  }),
  operation(
    "thought.edit",
    "Other words, or another moment or place. Only what is named changes.",
    {
      id: uuid,
      base_revision: z.number().int().describe("The `revision` it was changed from."),
      changes: z.object({
        body: z.string().min(1).max(20_000).optional(),
        written_at: moment.optional(),
        tz: z.string().optional(),
        lat: spot.lat.nullable().optional(),
        lng: spot.lng.nullable().optional(),
        accuracy_m: z.number().nullable().optional(),
        place_id: uuid.nullable().optional(),
      }),
    },
  ),
  operation("thought.pin", "It leads its day, or no longer does. A day has one lead.", {
    id: uuid,
    pinned: z.boolean(),
  }),
  operation("thought.delete", "Thrown away: it is kept for thirty days.", { id: uuid }),
  operation("thought.restore", "Brought back.", { id: uuid }),
  operation("thought.purge", "Deleted for good, on every device.", { id: uuid }),
  operation(
    "thought.locate",
    "Where it was written, found a moment after it was printed. A thought that has coordinates or a place already stays as it is.",
    {
      id: uuid,
      ...spot,
      accuracy_m: z.number().nullable(),
      place_id: uuid,
    },
  ),
  operation("thought.unlocate", "Its coordinates are forgotten. Its place's name stays.", {
    id: uuid,
  }),
  operation("place.create", "A place, sent before the first thought that names it.", {
    place: z.object({
      id: uuid,
      name: z.string().min(1).max(200),
      lat: spot.lat.nullable(),
      lng: spot.lng.nullable(),
      source: z.enum(["device", "server", "owner"]),
    }),
  }),
  operation("place.rename", "The owner's own word for a place.", { id: uuid, name: z.string() }),
  operation("place.clear", "Where it is is forgotten, and where its thoughts were written.", {
    id: uuid,
  }),
  operation("settings.set", "Settings. Only what is named changes.", {
    changes: settingsSchema.partial(),
  }),
  operation("sketch.create", "A drawing of an earlier Feed. A new client needs none.", {
    sketch: sketchSchema.extend({ data: z.string().min(1) }),
  }),
  operation("prompt.create", "A card of an earlier Feed. A new client needs none.", {
    prompt: z.object({ id: uuid, text: z.string() }),
  }),
]);
export type Operation = z.infer<typeof operationSchema>;

const seq = z.number().int();
/** A page of changes: rows of every kind, as the database has them. A kind with none may be left out. */
export const pullResponseSchema = z.object({
  /** How far this goes: the `since` of the next pull. */
  seq: seq.optional(),
  more: z.boolean(),
  thoughts: z
    .array(thoughtSchema.extend({ seq }).loose())
    .optional()
    .describe("New and changed ones. One that was thrown away has its `deleted_at`."),
  places: z.array(placeSchema.extend({ seq }).loose()).optional(),
  settings: z.array(settingsSchema.extend({ seq }).loose()).optional(),
  tombstones: z
    .array(z.looseObject({ table: z.string(), id: uuid, seq }))
    .optional()
    .describe("Rows that are gone for good: `fd_thoughts` is the table of thoughts."),
  sketches: z.array(sketchSchema.partial({ data: true }).loose()).optional(),
  prompts: z.array(z.looseObject({ id: z.guid(), text: z.string() })).optional(),
  /** The first sync's next page, while there is more. */
  next: z.object({ before_written_at: moment, before_id: uuid }).optional(),
});

// ── the routes ─────────────────────────────────────────────────────────────
export interface Route {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** Below `/api/v1`, with `{name}` for a parameter. */
  path: string;
  summary: string;
  /**
   * `none`: anyone. `setup`: anyone until setup is finished, then the owner. `wizard`: the same, and
   * then the owner's session alone, and no API token. `cookie`: the
   * browser's session cookie. `owner`: a bearer token, the owner's session or an API token.
   * `person`: the owner's session alone, and no API token.
   */
  auth: "none" | "setup" | "wizard" | "cookie" | "owner" | "person";
  request?: z.ZodType;
  /** What the document says is asked for, where that is more than the server looks at itself. */
  described?: z.ZodType;
  /** What a GET may be asked in its query. */
  query?: z.ZodObject;
  /** Left out when the answer is not JSON. */
  response?: z.ZodType;
  /** It answers with a stream of events, each with this as its data. */
  events?: z.ZodType;
  status?: 200 | 201;

  /** Or an API token with the passcode beside it. A token alone is refused. */
  proof?: true;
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
    described: z.object({ ops: z.array(operationSchema).min(1).max(100) }),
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
    path: "/live",
    summary:
      "Stays open, and says when there is something to pull: `ready` at once, then `change`, each with the newest seq.",
    auth: "owner",
    events: z.object({ seq: z.number().int() }),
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
    auth: "wizard",
    request: connectRequestSchema,
    response: connectResponseSchema,
  },
  {
    method: "POST",
    path: "/setup/check",
    summary: "Look at one field of a connection, and say what is wrong with it. Saves nothing.",
    auth: "wizard",
    request: checkFieldRequestSchema,
    response: fieldCheckSchema,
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
    path: "/auth/passkey/options",
    summary: "What to ask a browser for, to sign in with a passkey of this address.",
    auth: "none",
    response: passkeyOptionsSchema,
  },
  {
    method: "POST",
    path: "/auth/passkey",
    summary: "Sign in with a passkey.",
    auth: "none",
    request: passkeyRequestSchema,
    response: sessionSchema,
  },
  {
    method: "GET",
    path: "/auth/passkeys",
    summary: "The passkeys, of every address.",
    auth: "person",
    response: passkeysSchema,
  },
  {
    method: "POST",
    path: "/auth/passkeys/read",
    summary: "The passkeys, for an app: a GET has no body for its proof.",
    auth: "person",
    proof: true,
    response: passkeysSchema,
  },
  {
    method: "POST",
    path: "/auth/passkeys/options",
    summary: "What to ask a browser for, to make a passkey for this address.",
    auth: "person",
    response: passkeyOptionsSchema,
  },
  {
    method: "POST",
    path: "/auth/passkeys",
    summary: "Add the passkey a browser made.",
    auth: "person",
    request: addPasskeyRequestSchema,
    response: passkeySchema,
    status: 201,
  },
  {
    method: "DELETE",
    path: "/auth/passkeys/{id}",
    summary: "Remove a passkey.",
    auth: "person",
    proof: true,
    response: okSchema,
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
    proof: true,
    response: okSchema,
  },
  {
    method: "POST",
    path: "/auth/signout-everywhere",
    summary: "Sign every device out and re-key the owner.",
    auth: "person",
    proof: true,
    response: okSchema,
  },
  {
    method: "POST",
    path: "/auth/passcode/change",
    summary: "Change the passcode.",
    auth: "person",
    proof: true,
    request: changePasscodeRequestSchema,
    described: describedChange,
    response: okSchema,
  },
  {
    method: "GET",
    path: "/connection",
    summary: "How the server's connection to Supabase is, and how its tables are. No keys.",
    auth: "owner",
    response: connectionSchema,
  },
  {
    method: "POST",
    path: "/connection/test",
    summary: "Checks the saved connection again, one thing at a time. Changes nothing.",
    auth: "owner",
    response: connectionTestSchema,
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
    auth: "person",
    proof: true,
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
    auth: "person",
    proof: true,
    request: createTokenRequestSchema,
    response: createdTokenSchema,
    status: 201,
  },
  {
    method: "DELETE",
    path: "/tokens/{id}",
    summary: "Revoke an API token.",
    auth: "person",
    proof: true,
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
    path: "/places",
    summary: "Make a place. The same id again changes nothing.",
    auth: "owner",
    request: createPlaceRequestSchema,
    response: placeSchema,
    status: 201,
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
    path: "/papers/{day}",
    summary:
      "A day's paper, laid out as the app lays it out: what leads, the columns, the rest, the picture.",
    auth: "owner",
    response: paperSchema,
  },
  {
    method: "GET",
    path: "/back-page/{year}",
    summary: "A year as a crossword, a square a day, with the clues of the date asked for.",
    auth: "owner",
    query: backPageQuerySchema,
    response: backPageSchema,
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
  // What an API token is told.
  const PROOF_FAILURES = {
    403: {
      ...failure,
      description:
        "`needs_proof`: send the passcode with it. `wrong_passcode`: it was not that one.",
    },
    429: {
      ...failure,
      description:
        "`wait`: too many wrong passcodes, everybody's together. `Retry-After` says how long.",
    },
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
        schema:
          m[1] === "year"
            ? { type: "integer" }
            : { type: "string", format: m[1] === "day" ? "date" : "uuid" },
      })),
      ...Object.entries(asked?.properties ?? {}).map(([name, schema]) => ({
        name,
        in: "query",
        required: asked?.required?.includes(name) ?? false,
        schema,
      })),
    ];
    const takes = [route.described ?? route.request, route.proof && proofSchema]
      .filter((schema) => schema instanceof z.ZodType)
      .map((schema) => z.toJSONSchema(schema, { io: "input" }));
    const sent = takes.length
      ? { "application/json": { schema: takes.length > 1 ? { allOf: takes } : takes[0] } }
      : undefined;
    (paths[route.path] ??= {})[route.method.toLowerCase()] = {
      summary: route.summary,
      ...(parameters.length ? { parameters } : {}),
      ...(route.auth === "owner" || route.auth === "person" ? { security: [{ bearer: [] }] } : {}),
      ...(route.auth === "cookie"
        ? { security: [{ cookie: [] }, ...(route.proof ? [{ bearer: [] }] : [])] }
        : {}),
      ...(route.proof ? { "x-proof": "passcode" } : {}),
      ...(sent ? { requestBody: { required: Boolean(route.request), content: sent } } : {}),
      responses: {
        [route.status ?? 200]: route.response
          ? { description: "Done.", content: json(route.response) }
          : route.events
            ? {
                description: "Server-sent events, until either side ends it.",
                content: {
                  "text/event-stream": { schema: z.toJSONSchema(route.events, { io: "input" }) },
                },
              }
            : { description: "Done." },
        ...(route.proof ? PROOF_FAILURES : {}),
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
        "The API of one Feed instance. Send `Authorization: Bearer <token>` with an API token made in Settings. What has `x-proof` refuses a token alone, and takes one with the passcode in the body of that very request: `{ proof: { passcode } }`. A request over a limit is answered 429 with `Retry-After`.",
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

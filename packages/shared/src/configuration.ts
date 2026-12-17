// Every environment variable the server reads. This list is the one source: the table in
// docs/configuration.md is generated from it, and `.env.example` and the compose file are
// checked against it.

export interface ConfigVariable {
  name: string;
  /** What it does, in one or two sentences of Markdown. */
  description: string;
  /** What happens when it is not set. */
  whenUnset: string;
}

export const CONFIG_VARIABLES: readonly ConfigVariable[] = [
  {
    name: "APP_SECRET",
    description:
      "Key that encrypts the saved configuration in `/data/config.json`. Use 32 or more random characters. Changing it later makes the saved configuration unreadable, and setup must be run again.",
    whenUnset: "One is generated on first run and kept in `/data/secret`.",
  },
  {
    name: "PUBLIC_APP_URL",
    description: "The public address of the app, for example `https://feed.example.com`.",
    whenUnset: "Detected from the request and the proxy's forwarding headers.",
  },
  {
    name: "SUPABASE_URL",
    description: "Base URL of your Supabase, without `/rest/v1` or `/auth/v1`.",
    whenUnset: "The setup wizard asks for it.",
  },
  {
    name: "SUPABASE_ANON_KEY",
    description: "The Supabase anon key.",
    whenUnset: "The setup wizard asks for it.",
  },
  {
    name: "SUPABASE_SERVICE_ROLE_KEY",
    description: "The Supabase service role key. It is used only on the server.",
    whenUnset: "The setup wizard asks for it.",
  },
  {
    name: "DATABASE_URL",
    description:
      "Direct Postgres connection string, reachable from the container. Lets the app apply its own migrations.",
    whenUnset: "The setup wizard asks for it; it is optional there too.",
  },
  {
    name: "FEED_DATA_DIR",
    description:
      "Where the encrypted configuration, the generated secret and the lockout are kept. Only for running Feed outside its container.",
    whenUnset:
      "`/data`, the container's volume; when that cannot be written, `.data` beside the app.",
  },
  {
    name: "RESET_PASSCODE",
    description:
      "Set to `true` and restart to choose a new passcode in the app, then remove it and restart again. Thoughts are not touched.",
    whenUnset: "The passcode stays as it is.",
  },
  {
    name: "FEED_DEMO_ONLY",
    description:
      "Set to `true` to turn the whole instance into the demo: an invented archive held in the browser, no setup, no Supabase. Used for a public demo or a design review instance.",
    whenUnset: "The instance is a real journal, with the demo at `/demo`.",
  },
  {
    name: "FEED_GEOCODER_URL",
    description:
      "Base URL of a Nominatim-compatible geocoder, asked for neighbourhood names when place refinement is switched on in the app. It is sent coordinates rounded to three decimal places, at most once a second.",
    whenUnset: "`https://nominatim.openstreetmap.org`. Nothing is asked while refinement is off.",
  },
  {
    name: "FEED_GEOCODER_USER_AGENT",
    description:
      "How Feed names itself to the geocoder. Nominatim's usage policy asks for something that identifies the application; add a contact address if you run a busy instance.",
    whenUnset: "`Feed (self-hosted journal)`.",
  },
  {
    name: "FEED_WEATHER_URL",
    description:
      "The Open-Meteo forecast endpoint, asked for the weather of thoughts of the last two days when weather is switched on in the app. It is sent coordinates rounded to a tenth of a degree and a date.",
    whenUnset: "`https://api.open-meteo.com/v1/forecast`. Nothing is asked while weather is off.",
  },
  {
    name: "FEED_WEATHER_ARCHIVE_URL",
    description: "The Open-Meteo archive endpoint, asked for the weather of older thoughts.",
    whenUnset: "`https://archive-api.open-meteo.com/v1/archive`.",
  },
  {
    name: "FEED_PUSH_CONTACT",
    description:
      "Who a push service may write to about this instance's notifications: an `https://` address or a `mailto:`. It is sent to the browser's push service (Apple's, Google's or Mozilla's) with each daily nudge, and is the only thing about the instance that is.",
    whenUnset:
      "The address the owner switched nudges on at. Nothing is sent to any push service while nudges are off.",
  },
  {
    name: "FEED_MODEL_DIR",
    description:
      "The folder that holds the embedding model meaning reads thoughts with (`model.json` and the files it names).",
    whenUnset:
      "Where the full image has it (`/app/model`). The lite image has none, and meaning is then not available.",
  },
  {
    name: "FEED_MEANING_CPU",
    description:
      "The share of the time the meaning job may spend working, from above 0 to 1. After each batch it rests for the remainder, so that reading a large archive does not slow the app.",
    whenUnset: "`0.5`: as long resting as working.",
  },
  {
    name: "FEED_MEANING_THREADS",
    description: "How many threads the embedding model may use.",
    whenUnset: "Half the processors, and never fewer than one.",
  },
];

/** The text of docs/configuration.md. */
export function renderConfigurationDoc(): string {
  const cell = (text: string) => text.replace(/\|/g, "\\|");
  return [
    "# Configuration",
    "",
    "<!-- Generated from packages/shared/src/configuration.ts by `pnpm docs:config`. Do not edit by hand. -->",
    "",
    "Feed needs no environment variables: open it and the setup wizard asks for everything, then keeps it encrypted in the `/data` volume. Every variable below is optional. When one is set it wins over the value the wizard saved, and the wizard shows that field as set by the server.",
    "",
    "| Variable | What it does | When it is not set |",
    "|---|---|---|",
    ...CONFIG_VARIABLES.map(
      (v) => `| \`${v.name}\` | ${cell(v.description)} | ${cell(v.whenUnset)} |`,
    ),
    "",
  ].join("\n");
}

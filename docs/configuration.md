# Configuration

<!-- Generated from packages/shared/src/configuration.ts by `pnpm docs:config`. Do not edit by hand. -->

Feed needs no environment variables: open it and the setup wizard asks for everything, then keeps it encrypted in the `/data` volume. Every variable below is optional. When one is set it wins over the value the wizard saved, and the wizard shows that field as set by the server.

| Variable | What it does | When it is not set |
|---|---|---|
| `APP_SECRET` | Key that encrypts the saved configuration in `/data/config.json`. Use 32 or more random characters. Changing it later makes the saved configuration unreadable, and setup must be run again. | One is generated on first run and kept in `/data/secret`. |
| `PUBLIC_APP_URL` | The public address of the app, for example `https://feed.example.com`. | Detected from the request and the proxy's forwarding headers. |
| `SUPABASE_URL` | Base URL of your Supabase, without `/rest/v1` or `/auth/v1`. | The setup wizard asks for it. |
| `SUPABASE_ANON_KEY` | The Supabase anon key. | The setup wizard asks for it. |
| `SUPABASE_SERVICE_ROLE_KEY` | The Supabase service role key. It is used only on the server. | The setup wizard asks for it. |
| `DATABASE_URL` | Direct Postgres connection string, reachable from the container. Lets the app apply its own migrations. | The setup wizard asks for it; it is optional there too. |
| `FEED_DATA_DIR` | Where the encrypted configuration, the generated secret and the lockout are kept. Only for running Feed outside its container. | `/data`, the container's volume; when that cannot be written, `.data` beside the app. |
| `RESET_PASSCODE` | Set to `true` and restart to choose a new passcode in the app, then remove it and restart again. Thoughts are not touched. | The passcode stays as it is. |
| `FEED_DEMO_ONLY` | Set to `true` to turn the whole instance into the demo: an invented archive held in the browser, no setup, no Supabase. Used for a public demo or a design review instance. | The instance is a real journal, with the demo at `/demo`. |
| `FEED_GEOCODER_URL` | Base URL of a Nominatim-compatible geocoder, asked for neighbourhood names when place refinement is switched on in the app. It is sent coordinates rounded to three decimal places, at most once a second. | `https://nominatim.openstreetmap.org`. Nothing is asked while refinement is off. |
| `FEED_GEOCODER_USER_AGENT` | How Feed names itself to the geocoder. Nominatim's usage policy asks for something that identifies the application; add a contact address if you run a busy instance. | `Feed (self-hosted journal)`. |
| `FEED_WEATHER_URL` | The Open-Meteo forecast endpoint, asked for the weather of thoughts of the last two days when weather is switched on in the app. It is sent coordinates rounded to a tenth of a degree and a date. | `https://api.open-meteo.com/v1/forecast`. Nothing is asked while weather is off. |
| `FEED_WEATHER_ARCHIVE_URL` | The Open-Meteo archive endpoint, asked for the weather of older thoughts. | `https://archive-api.open-meteo.com/v1/archive`. |
| `FEED_PUSH_CONTACT` | Who a push service may write to about this instance's notifications: an `https://` address or a `mailto:`. It is sent to the browser's push service (Apple's, Google's or Mozilla's) with each daily nudge, and is the only thing about the instance that is. | The address the owner switched nudges on at. Nothing is sent to any push service while nudges are off. |
| `FEED_MODEL_DIR` | The folder that holds the embedding model meaning reads thoughts with (`model.json` and the files it names). | Where the full image has it (`/app/model`). The lite image has none, and meaning is then not available. |
| `FEED_MEANING_CPU` | The share of the time the meaning job may spend working, from above 0 to 1. After each batch it rests for the remainder, so that reading a large archive does not slow the app. | `0.5`: as long resting as working. |
| `FEED_MEANING_THREADS` | How many threads the embedding model may use. | Half the processors, and never fewer than one. |

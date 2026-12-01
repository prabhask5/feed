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
| `FEED_DEMO_ONLY` | Set to `true` to turn the whole instance into the demo: an invented archive held in the browser, no setup, no Supabase. Used for preview deployments. | The instance is a real journal, with the demo at `/demo`. |

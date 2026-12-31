# What local development needs

## The local stack

`dev/supabase` is a small Supabase-compatible stack for tests and local development: Postgres, GoTrue, PostgREST, Realtime and pg-meta behind one gateway.

```bash
pnpm stack:up      # http://127.0.0.1:24421, Postgres on 24422
pnpm stack:down    # stops it and deletes its data
```

The keys in `dev/supabase/dev.env` are made for this stack alone: they are signed with a secret that is written in the compose file and open nothing else. The ports are not Supabase's usual 54321 and 54322, so that the stack can run beside another project's.

The two ports (24421 for the gateway, 24422 for Postgres) are below the range an operating system hands out for outgoing connections (32768 and up on Linux), so that nothing can be holding one when the stack starts.

`pnpm dev:seed --into http://localhost:3000` sets up the Feed that runs there on this stack, with the passcode 314159, and fills it with ten invented years, the same each time; filled in twice, they are there once. They end on 30 December 2026, or on the day that `--end` says, and `--archive small` is two years. It refuses a Feed that is on any other Supabase, or on another computer.

## Stand-ins

`dev/stand-ins` stands in for the services that Feed asks and that are not its own, and each of them fails on request. Nothing in it is needed to run Feed: it is for seeing what happens when they fail.

```bash
pnpm stand-ins                        # starts them, and prints what to set
pnpm stand-ins fail supabase busy     # from now on, in another terminal
pnpm stand-ins well                   # all of them answer again
```

| Service    | Stands in for                                    | Address                           |
| ---------- | ------------------------------------------------ | --------------------------------- |
| `geocoder` | Nominatim                                        | `http://127.0.0.1:24431/geocoder` |
| `weather`  | Open-Meteo, its forecast and its archive         | `http://127.0.0.1:24431/weather`  |
| `supabase` | The local stack (`pnpm stack:up`), which answers | `http://127.0.0.1:24432`          |

Each can be `slow` (twenty seconds), `refused` (no answer), `half` (cut off in the middle), `busy` (429), `denied` (403), `down` (5xx) or `wrong` (a page where data was asked for). Give setup the third address in the place of the stack's. The first two are read from the environment when Feed starts: run `pnpm dev` with the lines that `pnpm stand-ins` prints, and switch on _Closer names_ (under Places) and _Note the weather_ in Settings. The server asks a minute after it starts, and then every hour.

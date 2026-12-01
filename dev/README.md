# The local stack

`dev/supabase` is a small Supabase-compatible stack for tests and local development: Postgres, GoTrue, PostgREST, Realtime and pg-meta behind one gateway.

```bash
pnpm stack:up      # http://127.0.0.1:54421, Postgres on 54422
pnpm stack:down    # stops it and deletes its data
```

The keys in `dev/supabase/dev.env` are made for this stack alone: they are signed with a secret that is written in the compose file and open nothing else. The ports are not Supabase's usual 54321 and 54322, so that the stack can run beside another project's.

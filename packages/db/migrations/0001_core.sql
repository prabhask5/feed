-- Feed · 0001 · core: the version table, the pull cursor, thoughts and their revisions,
-- sketches, places, settings, prompts, devices and the sign-in log, push subscriptions, API
-- tokens, applied operations and tombstones.
-- Every statement is idempotent, so the whole file can be run more than once.

create table if not exists public.fd_schema_version (
  version int primary key,
  applied_at timestamptz not null default now()
);
alter table public.fd_schema_version enable row level security;
drop policy if exists fd_schema_version_read on public.fd_schema_version;
create policy fd_schema_version_read on public.fd_schema_version
  for select to authenticated, service_role using (true);
revoke all on public.fd_schema_version from anon;
grant select on public.fd_schema_version to authenticated;
grant all on public.fd_schema_version to service_role;

-- ── the pull cursor ────────────────────────────────────────────────────────
-- Every synced row carries `seq`, taken from one sequence on every insert and update. A
-- device pulls "everything after the last seq I have", so a row must never commit with a
-- seq lower than one already handed out to a reader. A sequence alone does not give that:
-- a transaction that took 5 can commit after one that took 6. So a transaction that writes
-- a synced table first takes a lock that it holds until it commits; writers go one at a
-- time, and the order of their seqs is the order of their commits. The lock is taken by a
-- statement trigger, before any row is locked, so two writers cannot wait on each other.
create sequence if not exists public.fd_seq as bigint;
revoke all on sequence public.fd_seq from public, anon;
grant usage on sequence public.fd_seq to authenticated, service_role;

create or replace function public.fd_seq_lock()
returns trigger language plpgsql as $fn$
begin
  perform pg_advisory_xact_lock(815260317);
  return null;
end;
$fn$;

create or replace function public.fd_seq_stamp()
returns trigger language plpgsql as $fn$
begin
  new.seq := nextval('public.fd_seq');
  return new;
end;
$fn$;

create or replace function public.fd_set_updated_at()
returns trigger language plpgsql as $fn$
begin
  new.updated_at := now();
  return new;
end;
$fn$;

-- ── tags ───────────────────────────────────────────────────────────────────
-- A tag is `#` and up to 64 characters that are neither white space nor punctuation
-- (underscore allowed), where the `#` opens the text or follows a space, a tab, a line
-- break or an opening bracket or quotation mark. The classes are spelled out, not left to
-- `\s` and `\w`, whose meaning depends on the database's locale. A `#` inside a URL or a word is not a tag. The same rule, with
-- the same character classes, is in packages/shared/src/tags.ts; a parity test holds them
-- together. Tags are lower-cased and listed once, in the order they first appear.
create or replace function public.fd_tags(body text)
returns text[] language sql immutable parallel safe as $fn$
  select coalesce(array_agg(tag order by first), '{}')
  from (
    select lower(m[1]) as tag, min(n) as first
    from regexp_matches(
      body,
      '(?:^|[ \t\n\r\u00a0(\[{"''\u201c\u2018])#([^\u0001-\u0020\u007f-\u00a0!-/:-@\[-\^`{-~\u2000-\u206f\u3000-\u303f]{1,64})',
      'g'
    ) with ordinality as found(m, n)
    group by lower(m[1])
  ) tags;
$fn$;

-- Text without its accents, for search: "café" is found by "cafe". The extension's own
-- function is not immutable (it reads a dictionary by name); this one names the dictionary,
-- so it can be used in a generated column.
create extension if not exists unaccent with schema extensions;
create or replace function public.fd_unaccent(input text)
returns text language sql immutable parallel safe as $fn$
  select extensions.unaccent('extensions.unaccent'::regdictionary, input);
$fn$;

-- The hour of the day, 0 to 23, on the clock where a thought was written.
create or replace function public.fd_local_hour(written_at timestamptz, tz text)
returns int language sql immutable parallel safe as $fn$
  select extract(hour from written_at at time zone tz)::int;
$fn$;

-- ── places ─────────────────────────────────────────────────────────────────
create table if not exists public.fd_places (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  lat double precision,
  lng double precision,
  -- `device`: named from the bundled city list. `server`: refined by the geocoder. `owner`: renamed by hand.
  source text not null default 'device',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  seq bigint not null default 0,
  constraint fd_places_name_chk check (char_length(btrim(name)) between 1 and 200),
  constraint fd_places_source_chk check (source in ('device', 'server', 'owner')),
  constraint fd_places_lat_chk check (lat is null or lat between -90 and 90),
  constraint fd_places_lng_chk check (lng is null or lng between -180 and 180)
);
create index if not exists fd_places_seq_idx on public.fd_places (user_id, seq);

-- ── sketches ───────────────────────────────────────────────────────────────
create table if not exists public.fd_sketches (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  -- Strokes, encoded (spec 09). The first character is the encoding's version.
  data text not null,
  aspect text not null default 'square',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  seq bigint not null default 0,
  constraint fd_sketches_aspect_chk check (aspect in ('square', 'landscape', 'portrait')),
  constraint fd_sketches_data_chk check (char_length(data) between 1 and 2000000)
);
create index if not exists fd_sketches_seq_idx on public.fd_sketches (user_id, seq);

-- ── prompts ────────────────────────────────────────────────────────────────
-- Built-in prompts belong to no one and are read by everyone; the owner's are their own.
create table if not exists public.fd_prompts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid default auth.uid() references auth.users(id) on delete cascade,
  text text not null,
  is_builtin boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  seq bigint not null default 0,
  constraint fd_prompts_text_chk check (char_length(btrim(text)) between 1 and 300),
  constraint fd_prompts_owner_chk check (is_builtin = (user_id is null))
);
create unique index if not exists fd_prompts_builtin_uniq on public.fd_prompts (text) where is_builtin;
create index if not exists fd_prompts_seq_idx on public.fd_prompts (user_id, seq);

-- ── thoughts ───────────────────────────────────────────────────────────────
create table if not exists public.fd_thoughts (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  body text not null default '',
  sketch_id uuid references public.fd_sketches(id) on delete set null,
  written_at timestamptz not null,
  tz text not null,
  -- The page the thought belongs to: its date on the clock where it was written.
  local_date date generated always as ((written_at at time zone tz)::date) stored,
  lat double precision,
  lng double precision,
  accuracy_m real,
  place_id uuid references public.fd_places(id) on delete set null,
  weather jsonb,
  reply_to uuid references public.fd_thoughts(id) on delete set null,
  prompt_id uuid references public.fd_prompts(id) on delete set null,
  map_x real,
  map_y real,
  pinned boolean not null default false,
  source text not null default 'app',
  revision int not null default 1,
  tags text[] generated always as (public.fd_tags(body)) stored,
  search tsvector generated always as (to_tsvector('simple', public.fd_unaccent(body))) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  seq bigint not null default 0,
  constraint fd_thoughts_body_chk check (char_length(body) <= 20000),
  constraint fd_thoughts_content_chk check (char_length(btrim(body)) > 0 or sketch_id is not null),
  constraint fd_thoughts_lat_chk check (lat is null or (lat between -90 and 90 and lat = round(lat::numeric, 5)::double precision)),
  constraint fd_thoughts_lng_chk check (lng is null or (lng between -180 and 180 and lng = round(lng::numeric, 5)::double precision)),
  constraint fd_thoughts_source_chk check (source ~ '^(app|shortcut|api|import:[a-z0-9-]{1,32})$'),
  constraint fd_thoughts_revision_chk check (revision >= 1)
);
create index if not exists fd_thoughts_seq_idx on public.fd_thoughts (user_id, seq);
create index if not exists fd_thoughts_written_idx on public.fd_thoughts (user_id, written_at desc);
create index if not exists fd_thoughts_date_idx on public.fd_thoughts (user_id, local_date desc);
create index if not exists fd_thoughts_tags_idx on public.fd_thoughts using gin (tags);
create index if not exists fd_thoughts_search_idx on public.fd_thoughts using gin (search);
create index if not exists fd_thoughts_trash_idx on public.fd_thoughts (deleted_at) where deleted_at is not null;

create table if not exists public.fd_thought_revisions (
  thought_id uuid not null references public.fd_thoughts(id) on delete cascade,
  revision int not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  body text not null,
  sketch_id uuid,
  written_at timestamptz not null,
  place_id uuid,
  -- When this version was replaced.
  replaced_at timestamptz not null default now(),
  primary key (thought_id, revision)
);

create or replace function public.fd_thoughts_before()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $fn$
begin
  if not exists (select 1 from pg_timezone_names where name = new.tz) then
    raise exception 'Unknown time zone: %', new.tz using errcode = '22023';
  end if;
  if tg_op = 'UPDATE' then
    new.id := old.id;
    new.user_id := old.user_id;
    new.created_at := old.created_at;
    -- An edit keeps what was there before, and counts.
    if new.body is distinct from old.body or new.sketch_id is distinct from old.sketch_id
       or new.written_at is distinct from old.written_at or new.place_id is distinct from old.place_id then
      insert into public.fd_thought_revisions (thought_id, revision, user_id, body, sketch_id, written_at, place_id)
      values (old.id, old.revision, old.user_id, old.body, old.sketch_id, old.written_at, old.place_id);
      new.revision := old.revision + 1;
    else
      new.revision := old.revision;
    end if;
  end if;
  new.updated_at := now();
  new.seq := nextval('public.fd_seq');
  return new;
end;
$fn$;

create or replace function public.fd_revisions_frozen()
returns trigger language plpgsql as $fn$
begin
  raise exception 'A revision is never changed' using errcode = '42501';
end;
$fn$;
drop trigger if exists fd_revisions_frozen on public.fd_thought_revisions;
create trigger fd_revisions_frozen before update on public.fd_thought_revisions
  for each row execute function public.fd_revisions_frozen();

-- ── tombstones ─────────────────────────────────────────────────────────────
-- A thought purged from the trash, or a place or prompt deleted, leaves its id here, so a
-- device that was offline learns of it at its next pull.
create table if not exists public.fd_tombstones (
  seq bigint primary key default nextval('public.fd_seq'),
  user_id uuid not null references auth.users(id) on delete cascade,
  table_name text not null,
  row_id uuid not null,
  deleted_at timestamptz not null default now()
);
create index if not exists fd_tombstones_user_idx on public.fd_tombstones (user_id, seq);

create or replace function public.fd_record_tombstone()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $fn$
begin
  -- Nothing to tell anyone when the owner's account itself is going.
  if exists (select 1 from auth.users u where u.id = old.user_id) then
    insert into public.fd_tombstones (user_id, table_name, row_id) values (old.user_id, tg_table_name, old.id);
  end if;
  return old;
end;
$fn$;

-- ── settings ───────────────────────────────────────────────────────────────
create table if not exists public.fd_settings (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  theme text not null default 'system',
  -- Seconds in the background before the lock returns. 0: at once. Null: never.
  lock_after_s int default 300,
  place boolean not null default false,
  place_refine boolean not null default false,
  weather boolean not null default false,
  nudges boolean not null default false,
  meaning boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  seq bigint not null default 0,
  constraint fd_settings_theme_chk check (theme in ('system', 'day', 'night')),
  constraint fd_settings_lock_chk check (lock_after_s is null or lock_after_s in (0, 60, 300, 3600))
);

-- ── devices, the sign-in log, push, API tokens ─────────────────────────────
create table if not exists public.fd_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  kind text not null,
  last_seen_at timestamptz not null default now(),
  auth_session_id uuid,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint fd_devices_kind_chk check (kind in ('web', 'pwa')),
  constraint fd_devices_name_chk check (char_length(btrim(name)) between 1 and 120)
);
create index if not exists fd_devices_user_idx on public.fd_devices (user_id, last_seen_at desc);
create index if not exists fd_devices_session_idx on public.fd_devices (auth_session_id);

-- Marks the calling session's device as seen. The session id comes from the JWT.
create or replace function public.fd_device_seen()
returns void language sql volatile security definer set search_path = public, pg_temp as $fn$
  update public.fd_devices d
     set last_seen_at = now()
   where d.user_id = auth.uid()
     and d.revoked_at is null
     and d.auth_session_id = nullif(coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'session_id', ''), '')::uuid
     and d.last_seen_at < now() - interval '1 minute';
$fn$;
revoke all on function public.fd_device_seen() from public, anon;
grant execute on function public.fd_device_seen() to authenticated, service_role;

create table if not exists public.fd_auth_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null,
  device_kind text,
  ip text,
  created_at timestamptz not null default now(),
  constraint fd_auth_events_kind_chk check (kind in (
    'passcode_success', 'passcode_failure', 'passcode_locked', 'passcode_changed', 'passcode_reset',
    'signed_out', 'signed_out_everywhere', 'device_revoked', 'token_created', 'token_revoked'))
);
create index if not exists fd_auth_events_user_idx on public.fd_auth_events (user_id, created_at desc);

create table if not exists public.fd_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  endpoint text not null,
  p256dh text not null,
  auth text not null,
  device_id uuid references public.fd_devices(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint fd_push_endpoint_uniq unique (endpoint),
  constraint fd_push_endpoint_chk check (endpoint ~ '^https://')
);
create index if not exists fd_push_user_idx on public.fd_push_subscriptions (user_id);

-- An API token is shown once; only its SHA-256 is kept. The server looks a token up by its
-- hash with the service role and then acts as the owner.
create table if not exists public.fd_api_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  token_hash text not null,
  -- The first characters of the token, so that the owner can tell tokens apart.
  hint text not null,
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  constraint fd_api_tokens_hash_uniq unique (token_hash),
  constraint fd_api_tokens_name_chk check (char_length(btrim(name)) between 1 and 120)
);
create index if not exists fd_api_tokens_user_idx on public.fd_api_tokens (user_id, created_at desc);

-- An operation from a device's outbox that has been applied, so that sending it again
-- changes nothing.
create table if not exists public.fd_applied_ops (
  op_id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  applied_at timestamptz not null default now()
);
create index if not exists fd_applied_ops_age_idx on public.fd_applied_ops (applied_at);

-- ── triggers ───────────────────────────────────────────────────────────────
do $do$
declare
  t text;
begin
  -- Synced tables: one writer at a time, and a new seq on every insert and update.
  foreach t in array array['fd_thoughts', 'fd_sketches', 'fd_places', 'fd_prompts', 'fd_settings'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_seq_lock', t);
    execute format('create trigger %I before insert or update or delete on public.%I for each statement execute function public.fd_seq_lock()', t || '_seq_lock', t);
  end loop;
  foreach t in array array['fd_sketches', 'fd_places', 'fd_prompts', 'fd_settings'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_seq', t);
    execute format('create trigger %I before insert or update on public.%I for each row execute function public.fd_seq_stamp()', t || '_seq', t);
    execute format('drop trigger if exists %I on public.%I', t || '_updated', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.fd_set_updated_at()', t || '_updated', t);
  end loop;
  foreach t in array array['fd_devices', 'fd_push_subscriptions'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_updated', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.fd_set_updated_at()', t || '_updated', t);
  end loop;
  -- Rows whose deletion a device must hear of.
  foreach t in array array['fd_thoughts', 'fd_sketches', 'fd_places', 'fd_prompts'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_tombstone', t);
    execute format('create trigger %I after delete on public.%I for each row execute function public.fd_record_tombstone()', t || '_tombstone', t);
  end loop;
end;
$do$;
drop trigger if exists fd_thoughts_before on public.fd_thoughts;
create trigger fd_thoughts_before before insert or update on public.fd_thoughts
  for each row execute function public.fd_thoughts_before();

-- ── row level security ─────────────────────────────────────────────────────
-- The owner reads and writes their own rows, and no one else's. What only the server
-- writes (devices, the sign-in log, tokens, tombstones, revisions) is read-only to them.
do $do$
declare
  t text;
begin
  foreach t in array array['fd_thoughts', 'fd_sketches', 'fd_places', 'fd_settings', 'fd_push_subscriptions', 'fd_applied_ops'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_owner', t);
    execute format('create policy %I on public.%I for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t || '_owner', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
  foreach t in array array['fd_thought_revisions', 'fd_tombstones', 'fd_devices', 'fd_auth_events', 'fd_api_tokens'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_owner', t);
    execute format('create policy %I on public.%I for select to authenticated using (user_id = (select auth.uid()))', t || '_owner', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end;
$do$;
-- The hash of a token is for the server alone.
revoke select on public.fd_api_tokens from authenticated;
grant select (id, user_id, name, hint, last_used_at, revoked_at, created_at) on public.fd_api_tokens to authenticated;

alter table public.fd_prompts enable row level security;
drop policy if exists fd_prompts_read on public.fd_prompts;
create policy fd_prompts_read on public.fd_prompts
  for select to authenticated using (is_builtin or user_id = (select auth.uid()));
drop policy if exists fd_prompts_insert on public.fd_prompts;
create policy fd_prompts_insert on public.fd_prompts
  for insert to authenticated with check (not is_builtin and user_id = (select auth.uid()));
drop policy if exists fd_prompts_update on public.fd_prompts;
create policy fd_prompts_update on public.fd_prompts
  for update to authenticated using (not is_builtin and user_id = (select auth.uid()))
  with check (not is_builtin and user_id = (select auth.uid()));
drop policy if exists fd_prompts_delete on public.fd_prompts;
create policy fd_prompts_delete on public.fd_prompts
  for delete to authenticated using (not is_builtin and user_id = (select auth.uid()));
revoke all on public.fd_prompts from anon, authenticated;
grant select, insert, update, delete on public.fd_prompts to authenticated;
grant all on public.fd_prompts to service_role;

revoke all on function public.fd_tags(text) from public, anon;
revoke all on function public.fd_local_hour(timestamptz, text) from public, anon;
revoke all on function public.fd_unaccent(text) from public, anon;
grant execute on function public.fd_unaccent(text) to authenticated, service_role;
grant execute on function public.fd_tags(text) to authenticated, service_role;
grant execute on function public.fd_local_hour(timestamptz, text) to authenticated, service_role;

-- Realtime tells an open app that there is something to pull.
do $do$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'fd_thoughts') then
    alter publication supabase_realtime add table public.fd_thoughts;
  end if;
end;
$do$;

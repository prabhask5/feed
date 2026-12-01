-- Feed · 0002 · sync: applying a device's operations exactly once, and the two ways a device
-- pulls (everything after a seq; and, for a first sync, thoughts from the newest back).
-- Every statement is idempotent, so the whole file can be run more than once.

-- A thought edited on two devices that had not heard of each other: both versions are
-- kept (one current, one a revision) and the thought carries this mark.
alter table public.fd_thoughts add column if not exists edit_conflict boolean not null default false;

-- ── a faster check of the time zone ────────────────────────────────────────
-- 0001 looked every thought's zone up in `pg_timezone_names`, a view that reads the zone
-- files each time it is asked: about 40 ms a thought. The zone is now tried instead, which
-- is what the page column does with it anyway. It must be a name (`Asia/Tokyo`, `UTC`,
-- `Etc/GMT+5`), not an offset or a rule written out.
create or replace function public.fd_known_tz(tz text)
returns boolean language plpgsql immutable parallel safe as $fn$
begin
  if tz is null or tz !~ '^[A-Za-z][A-Za-z_]*(/[A-Za-z0-9_+-]+){0,2}$' then
    return false;
  end if;
  perform timestamptz '2000-01-01 00:00:00+00' at time zone tz;
  return true;
exception when others then
  return false;
end;
$fn$;
revoke all on function public.fd_known_tz(text) from public, anon;
grant execute on function public.fd_known_tz(text) to authenticated, service_role;

create or replace function public.fd_thoughts_before()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $fn$
begin
  if tg_op = 'INSERT' or new.tz is distinct from old.tz then
    if not public.fd_known_tz(new.tz) then
      raise exception 'Unknown time zone: %', new.tz using errcode = '22023';
    end if;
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

-- ── applying operations ────────────────────────────────────────────────────
-- One operation, as its own function so that a refusal undoes only itself.
--   thought.create   { thought: { id, body, written_at, tz, ... } }   insert, or nothing when the id is there
--   thought.edit     { id, base_revision, changes: { body?, written_at?, tz?, lat?, lng?, accuracy_m?, place_id?, sketch_id? } }
--   thought.delete   { id }            into the trash
--   thought.restore  { id }            out of it
--   thought.pin      { id, pinned }
create or replace function public.fd_apply_op(op jsonb)
returns void language plpgsql as $fn$
declare
  kind text := op ->> 'kind';
  t jsonb := op -> 'thought';
  c jsonb := coalesce(op -> 'changes', '{}'::jsonb);
  target uuid := (op ->> 'id')::uuid;
  current_revision int;
begin
  if kind = 'thought.create' then
    if t is null or t ->> 'id' is null then
      raise exception 'A thought.create needs a thought with an id' using errcode = '22023';
    end if;
    insert into public.fd_thoughts
      (id, body, sketch_id, written_at, tz, lat, lng, accuracy_m, place_id, reply_to, prompt_id, map_x, map_y, pinned, source)
    values (
      (t ->> 'id')::uuid,
      coalesce(t ->> 'body', ''),
      (t ->> 'sketch_id')::uuid,
      (t ->> 'written_at')::timestamptz,
      t ->> 'tz',
      (t ->> 'lat')::double precision,
      (t ->> 'lng')::double precision,
      (t ->> 'accuracy_m')::real,
      (t ->> 'place_id')::uuid,
      (t ->> 'reply_to')::uuid,
      (t ->> 'prompt_id')::uuid,
      (t ->> 'map_x')::real,
      (t ->> 'map_y')::real,
      coalesce((t ->> 'pinned')::boolean, false),
      coalesce(t ->> 'source', 'app')
    )
    on conflict (id) do nothing;
    return;
  end if;

  if target is null then
    raise exception 'The operation names no thought' using errcode = '22023';
  end if;
  select revision into current_revision from public.fd_thoughts where id = target for update;
  if not found then
    raise exception 'There is no such thought' using errcode = 'P0002';
  end if;

  if kind = 'thought.edit' then
    update public.fd_thoughts set
      body = case when c ? 'body' then c ->> 'body' else body end,
      written_at = case when c ? 'written_at' then (c ->> 'written_at')::timestamptz else written_at end,
      tz = case when c ? 'tz' then c ->> 'tz' else tz end,
      lat = case when c ? 'lat' then (c ->> 'lat')::double precision else lat end,
      lng = case when c ? 'lng' then (c ->> 'lng')::double precision else lng end,
      accuracy_m = case when c ? 'accuracy_m' then (c ->> 'accuracy_m')::real else accuracy_m end,
      place_id = case when c ? 'place_id' then (c ->> 'place_id')::uuid else place_id end,
      sketch_id = case when c ? 'sketch_id' then (c ->> 'sketch_id')::uuid else sketch_id end,
      -- Made on a version that has since been replaced: it still applies, and the thought says so.
      edit_conflict = edit_conflict or coalesce((op ->> 'base_revision')::int, current_revision) < current_revision
    where id = target;
  elsif kind = 'thought.delete' then
    update public.fd_thoughts set deleted_at = coalesce(deleted_at, now()) where id = target;
  elsif kind = 'thought.restore' then
    update public.fd_thoughts set deleted_at = null where id = target;
  elsif kind = 'thought.pin' then
    update public.fd_thoughts set pinned = coalesce((op ->> 'pinned')::boolean, false) where id = target;
  else
    raise exception 'Unknown operation: %', coalesce(kind, '(none)') using errcode = '22023';
  end if;
end;
$fn$;

-- Applies a device's operations in order, each exactly once: an operation whose `op_id` has
-- been applied before is answered `replayed` and changes nothing. One that the database
-- refuses (a rule broken, a thought that is not there) is answered `refused` with the reason
-- and undone by itself; the ones after it still apply. A fault that is not about the
-- operation (a deadlock, a timeout) fails the whole call, which the device sends again.
create or replace function public.fd_apply_ops(ops jsonb)
returns jsonb language plpgsql as $fn$
declare
  op jsonb;
  results jsonb := '[]'::jsonb;
  fresh int;
  state text;
  message text;
begin
  if jsonb_typeof(ops) is distinct from 'array' then
    raise exception 'Operations are sent as an array' using errcode = '22023';
  end if;
  if jsonb_array_length(ops) > 100 then
    raise exception 'At most 100 operations at a time' using errcode = '22023';
  end if;
  for op in select value from jsonb_array_elements(ops) loop
    begin
      insert into public.fd_applied_ops (op_id) values ((op ->> 'op_id')::uuid) on conflict (op_id) do nothing;
      get diagnostics fresh = row_count;
      if fresh = 0 then
        results := results || jsonb_build_object('op_id', op ->> 'op_id', 'status', 'replayed');
      else
        perform public.fd_apply_op(op);
        results := results || jsonb_build_object('op_id', op ->> 'op_id', 'status', 'applied');
      end if;
    exception when others then
      get stacked diagnostics state = returned_sqlstate, message = message_text;
      -- Data that is not right (22), a constraint (23), a rule of ours (P0), not allowed (42501).
      if left(state, 2) in ('22', '23', 'P0') or state = '42501' then
        results := results || jsonb_build_object('op_id', op ->> 'op_id', 'status', 'refused', 'code', state, 'message', message);
      else
        raise;
      end if;
    end;
  end loop;
  return results;
end;
$fn$;

-- ── pulling ────────────────────────────────────────────────────────────────
-- A thought as a device keeps it: every column but the search vector and the owner.
create or replace function public.fd_thought_json(t public.fd_thoughts)
returns jsonb language sql stable as $fn$
  select to_jsonb(t) - 'search' - 'user_id';
$fn$;

-- Everything with a seq after `since_seq`, oldest change first, at most `lim` rows of all
-- kinds together, with the seq to ask from next. A sketch comes without its strokes, which
-- are fetched when it is looked at.
create or replace function public.fd_pull(since_seq bigint default 0, lim int default 500)
returns jsonb language plpgsql stable as $fn$
declare
  upto bigint;
  found int;
  size int := least(greatest(coalesce(lim, 500), 1), 2000);
begin
  select max(seq), count(*) into upto, found from (
    select seq from (
      select seq from public.fd_thoughts where seq > since_seq
      union all select seq from public.fd_sketches where seq > since_seq
      union all select seq from public.fd_places where seq > since_seq
      union all select seq from public.fd_prompts where seq > since_seq
      union all select seq from public.fd_settings where seq > since_seq
      union all select seq from public.fd_tombstones where seq > since_seq
    ) every order by seq limit size
  ) page;
  if upto is null then
    return jsonb_build_object('seq', since_seq, 'more', false);
  end if;
  return jsonb_build_object(
    'seq', upto,
    'more', found = size,
    'thoughts', (select coalesce(jsonb_agg(public.fd_thought_json(t) order by t.seq), '[]') from public.fd_thoughts t where t.seq > since_seq and t.seq <= upto),
    'sketches', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'aspect', s.aspect, 'updated_at', s.updated_at, 'seq', s.seq) order by s.seq), '[]') from public.fd_sketches s where s.seq > since_seq and s.seq <= upto),
    'places', (select coalesce(jsonb_agg(to_jsonb(p) - 'user_id' order by p.seq), '[]') from public.fd_places p where p.seq > since_seq and p.seq <= upto),
    'prompts', (select coalesce(jsonb_agg(to_jsonb(p) - 'user_id' order by p.seq), '[]') from public.fd_prompts p where p.seq > since_seq and p.seq <= upto),
    'settings', (select coalesce(jsonb_agg(to_jsonb(s) - 'user_id' order by s.seq), '[]') from public.fd_settings s where s.seq > since_seq and s.seq <= upto),
    'tombstones', (select coalesce(jsonb_agg(jsonb_build_object('table', d.table_name, 'id', d.row_id, 'seq', d.seq) order by d.seq), '[]') from public.fd_tombstones d where d.seq > since_seq and d.seq <= upto)
  );
end;
$fn$;

-- A first sync: thoughts from the newest back, a page at a time, so that today is on the
-- device at once. The first page (no `before`) also carries the small tables whole, and the
-- seq as it stood: when the last page is in, the device pulls by seq from there, which
-- brings whatever changed while it was unpacking.
create or replace function public.fd_pull_initial(
  before_written_at timestamptz default null,
  before_id uuid default null,
  lim int default 500
)
returns jsonb language plpgsql stable as $fn$
declare
  size int := least(greatest(coalesce(lim, 500), 1), 2000);
  page jsonb;
  result jsonb;
begin
  select coalesce(jsonb_agg(public.fd_thought_json(t) order by t.written_at desc, t.id desc), '[]') into page
  from (
    select * from public.fd_thoughts
    where before_written_at is null or (written_at, id) < (before_written_at, before_id)
    order by written_at desc, id desc
    limit size
  ) t;
  result := jsonb_build_object('thoughts', page, 'more', jsonb_array_length(page) = size);
  if before_written_at is null then
    result := result || jsonb_build_object(
      'seq', (select greatest(
        (select coalesce(max(seq), 0) from public.fd_thoughts),
        (select coalesce(max(seq), 0) from public.fd_sketches),
        (select coalesce(max(seq), 0) from public.fd_places),
        (select coalesce(max(seq), 0) from public.fd_prompts),
        (select coalesce(max(seq), 0) from public.fd_settings),
        (select coalesce(max(seq), 0) from public.fd_tombstones))),
      'sketches', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'aspect', s.aspect, 'updated_at', s.updated_at, 'seq', s.seq)), '[]') from public.fd_sketches s),
      'places', (select coalesce(jsonb_agg(to_jsonb(p) - 'user_id'), '[]') from public.fd_places p),
      'prompts', (select coalesce(jsonb_agg(to_jsonb(p) - 'user_id'), '[]') from public.fd_prompts p),
      'settings', (select coalesce(jsonb_agg(to_jsonb(s) - 'user_id'), '[]') from public.fd_settings s)
    );
  end if;
  return result;
end;
$fn$;
create index if not exists fd_thoughts_newest_idx on public.fd_thoughts (user_id, written_at desc, id desc);

do $do$
declare
  f text;
begin
  foreach f in array array[
    'fd_apply_op(jsonb)', 'fd_apply_ops(jsonb)', 'fd_thought_json(public.fd_thoughts)',
    'fd_pull(bigint, int)', 'fd_pull_initial(timestamptz, uuid, int)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated, service_role', f);
  end loop;
end;
$do$;

-- A device's own applied operations are of no use after a month: by then it has long been
-- told. (The purge job, spec 02, deletes them.)

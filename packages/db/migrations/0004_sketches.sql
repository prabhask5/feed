-- Feed · 0004 · sketches: a drawing is sent by a device as an operation, before the thought
-- that carries it, and goes when its thought is deleted for good.
-- Every statement is idempotent, so the whole file can be run more than once.

-- `sketch.create { sketch: { id, data, aspect } }` keeps a drawing: its strokes, encoded
-- (spec 09). The same id again changes nothing.
create or replace function public.fd_apply_op(op jsonb)
returns void language plpgsql as $fn$
declare
  kind text := op ->> 'kind';
  t jsonb := op -> 'thought';
  c jsonb := coalesce(op -> 'changes', '{}'::jsonb);
  target uuid := (op ->> 'id')::uuid;
  current_revision int;
  drawn uuid;
begin
  if kind = 'sketch.create' then
    if t is not null or op -> 'sketch' ->> 'id' is null then
      raise exception 'A sketch.create needs a sketch with an id' using errcode = '22023';
    end if;
    insert into public.fd_sketches (id, data, aspect)
    values ((op -> 'sketch' ->> 'id')::uuid, op -> 'sketch' ->> 'data', coalesce(op -> 'sketch' ->> 'aspect', 'square'))
    on conflict (id) do nothing;
    return;
  end if;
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
  if kind = 'thought.purge' then
    -- Its drawing goes with it: a sketch belongs to one thought.
    delete from public.fd_thoughts where id = target returning sketch_id into drawn;
    if drawn is not null then
      delete from public.fd_sketches where id = drawn;
    end if;
    return;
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

-- The purge job takes the drawings of the thoughts it deletes.
create or replace function public.fd_purge(days int default 30)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  thoughts int;
  ops int;
begin
  with gone as (
    delete from public.fd_thoughts
      where deleted_at is not null and deleted_at < now() - make_interval(days => days)
      returning sketch_id
  ), counted as (
    select count(*) as n from gone
  ), drawings as (
    delete from public.fd_sketches where id in (select sketch_id from gone where sketch_id is not null)
  )
  select n into thoughts from counted;
  delete from public.fd_applied_ops where applied_at < now() - make_interval(days => days);
  get diagnostics ops = row_count;
  return jsonb_build_object('thoughts', thoughts, 'ops', ops);
end;
$fn$;
revoke all on function public.fd_purge(int) from public, anon, authenticated;
grant execute on function public.fd_purge(int) to service_role;

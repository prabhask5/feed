-- Feed · 0003 · the trash: deleting a thought for good as an operation a device can send,
-- and the job that empties the trash of what has been in it for thirty days.
-- Every statement is idempotent, so the whole file can be run more than once.

-- `thought.purge { id }` deletes a thought for good. Its revisions go with it, and it leaves
-- a tombstone, so that every other device takes it off too. A thought that is already gone
-- is gone: sending the purge again, or for a thought another device purged, is not refused.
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
  if kind = 'thought.purge' then
    delete from public.fd_thoughts where id = target;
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

-- The owner may delete their own thoughts for good (the policy of 0001 allows it); what a
-- thought leaves behind is written by the tombstone trigger.

-- ── the purge job ──────────────────────────────────────────────────────────
-- Empties the trash of every thought that has been in it for `days` days, and forgets the
-- operations applied longer ago than that (a device has long been told). The server runs it
-- with the service role; run twice, the second run finds nothing to do.
create or replace function public.fd_purge(days int default 30)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  thoughts int;
  ops int;
begin
  delete from public.fd_thoughts
    where deleted_at is not null and deleted_at < now() - make_interval(days => days);
  get diagnostics thoughts = row_count;
  delete from public.fd_applied_ops where applied_at < now() - make_interval(days => days);
  get diagnostics ops = row_count;
  return jsonb_build_object('thoughts', thoughts, 'ops', ops);
end;
$fn$;
revoke all on function public.fd_purge(int) from public, anon, authenticated;
grant execute on function public.fd_purge(int) to service_role;

-- The revisions of a thought are read by the device that shows them (spec 08): the policy of
-- 0001 lets the owner read their own.
create index if not exists fd_thought_revisions_thought_idx on public.fd_thought_revisions (thought_id, revision);

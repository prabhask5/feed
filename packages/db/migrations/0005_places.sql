-- Feed · 0005 · places and settings from the device (spec 10): a place is made, renamed and
-- has its coordinates cleared by operations; a fix that arrives after the stamp completes the
-- thought without counting as an edit; the settings row is changed by an operation.
-- Every statement is idempotent, so the whole file can be run more than once.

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
    -- (A place given to a thought that had none completes its stamp, and replaces nothing.)
    if new.body is distinct from old.body or new.sketch_id is distinct from old.sketch_id
       or new.written_at is distinct from old.written_at
       or (old.place_id is not null and new.place_id is distinct from old.place_id) then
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

--   place.create     { place: { id, name, lat, lng, source? } }   the same id again changes nothing
--   place.rename     { id, name }
--   place.clear      { id }                                        forgets where; keeps the name
--   thought.locate   { id, lat, lng, accuracy_m, place_id }        only for a thought with no place yet
--   thought.unlocate { id }                                        forgets the coordinates; keeps the place
--   settings.set     { changes: { place?, weather?, theme?, … } }
create or replace function public.fd_apply_op(op jsonb)
returns void language plpgsql as $fn$
declare
  kind text := op ->> 'kind';
  t jsonb := op -> 'thought';
  p jsonb := op -> 'place';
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

  if kind = 'place.create' then
    if p is null or p ->> 'id' is null then
      raise exception 'A place.create needs a place with an id' using errcode = '22023';
    end if;
    insert into public.fd_places (id, name, lat, lng, source)
    values (
      (p ->> 'id')::uuid,
      p ->> 'name',
      (p ->> 'lat')::double precision,
      (p ->> 'lng')::double precision,
      coalesce(p ->> 'source', 'device')
    )
    on conflict (id) do nothing;
    return;
  end if;
  if kind = 'settings.set' then
    -- The one row of settings, made the first time one is changed. Only what is named changes.
    insert into public.fd_settings (user_id) values (auth.uid()) on conflict (user_id) do nothing;
    update public.fd_settings set
      theme = case when c ? 'theme' then c ->> 'theme' else theme end,
      lock_after_s = case when c ? 'lock_after_s' then (c ->> 'lock_after_s')::int else lock_after_s end,
      place = case when c ? 'place' then (c ->> 'place')::boolean else place end,
      place_refine = case when c ? 'place_refine' then (c ->> 'place_refine')::boolean else place_refine end,
      weather = case when c ? 'weather' then (c ->> 'weather')::boolean else weather end,
      nudges = case when c ? 'nudges' then (c ->> 'nudges')::boolean else nudges end,
      meaning = case when c ? 'meaning' then (c ->> 'meaning')::boolean else meaning end
    where user_id = auth.uid();
    return;
  end if;

  if target is null then
    raise exception 'The operation names nothing' using errcode = '22023';
  end if;
  if kind = 'place.rename' then
    -- The owner's own word for a place, on every thought written there.
    update public.fd_places set name = op ->> 'name', source = 'owner' where id = target;
    if not found then
      raise exception 'There is no such place' using errcode = 'P0002';
    end if;
    return;
  end if;
  if kind = 'place.clear' then
    -- The name stays; where it is, and where each thought there was written, is forgotten.
    update public.fd_places set lat = null, lng = null where id = target;
    if not found then
      raise exception 'There is no such place' using errcode = 'P0002';
    end if;
    update public.fd_thoughts set lat = null, lng = null, accuracy_m = null
      where place_id = target and (lat is not null or lng is not null);
    return;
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
  elsif kind = 'thought.locate' then
    -- A fix that came just after the stamp completes it (spec 10). A thought that already
    -- says where it was written is left as it is, so the same fix twice changes nothing.
    update public.fd_thoughts set
      lat = (op ->> 'lat')::double precision,
      lng = (op ->> 'lng')::double precision,
      accuracy_m = (op ->> 'accuracy_m')::real,
      place_id = (op ->> 'place_id')::uuid
    where id = target and lat is null and lng is null and place_id is null;
  elsif kind = 'thought.unlocate' then
    update public.fd_thoughts set lat = null, lng = null, accuracy_m = null
      where id = target and (lat is not null or lng is not null);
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

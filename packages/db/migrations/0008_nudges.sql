-- Feed · 0008 · nudges (spec 13): when the owner wants the day's one reminder.
-- Every statement is idempotent, so the whole file can be run more than once.

-- The window of the day a nudge may come in (hours on the clock, from the first up to but
-- not including the second), the days of the week it may come on (0 is Monday), and the time
-- zone the clock is read in: the zone of the device the owner switched nudges on from.
alter table public.fd_settings add column if not exists nudge_from smallint not null default 9;
alter table public.fd_settings add column if not exists nudge_to smallint not null default 21;
alter table public.fd_settings add column if not exists nudge_days smallint[] not null default '{0,1,2,3,4,5,6}';
alter table public.fd_settings add column if not exists nudge_tz text not null default 'UTC';
do $do$
begin
  if not exists (select 1 from pg_constraint where conname = 'fd_settings_nudge_window_chk') then
    alter table public.fd_settings add constraint fd_settings_nudge_window_chk
      check (nudge_from between 0 and 23 and nudge_to between 1 and 24 and nudge_from < nudge_to);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'fd_settings_nudge_days_chk') then
    alter table public.fd_settings add constraint fd_settings_nudge_days_chk
      check (nudge_days <@ array[0,1,2,3,4,5,6]::smallint[]);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'fd_settings_nudge_tz_chk') then
    alter table public.fd_settings add constraint fd_settings_nudge_tz_chk check (public.fd_known_tz(nudge_tz));
  end if;
end
$do$;

-- One operation, as in 0007, with the four settings above:
--   settings.set   { changes: { …, nudge_from?, nudge_to?, nudge_days?, nudge_tz? } }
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
  if kind = 'prompt.create' then
    -- A card of the owner's own for the deck. The same id again changes nothing.
    if op -> 'prompt' ->> 'id' is null then
      raise exception 'A prompt.create needs a prompt with an id' using errcode = '22023';
    end if;
    insert into public.fd_prompts (id, text)
    values ((op -> 'prompt' ->> 'id')::uuid, op -> 'prompt' ->> 'text')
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
      meaning = case when c ? 'meaning' then (c ->> 'meaning')::boolean else meaning end,
      prompts = case when c ? 'prompts' then c ->> 'prompts' else prompts end,
      nudge_from = case when c ? 'nudge_from' then (c ->> 'nudge_from')::smallint else nudge_from end,
      nudge_to = case when c ? 'nudge_to' then (c ->> 'nudge_to')::smallint else nudge_to end,
      nudge_days = case when c ? 'nudge_days'
        then coalesce((select array_agg(value::smallint order by value::smallint) from jsonb_array_elements_text(c -> 'nudge_days')), '{}')
        else nudge_days end,
      nudge_tz = case when c ? 'nudge_tz' then c ->> 'nudge_tz' else nudge_tz end,
      retired_prompts = case when c ? 'retired_prompts'
        then coalesce((select array_agg(value::uuid) from jsonb_array_elements_text(c -> 'retired_prompts')), '{}')
        else retired_prompts end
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

-- Feed · 0007 · the prompt deck (spec 13): the built-in cards, the owner's own, which cards
-- the owner has retired, and how often a card is shown.
-- Every statement is idempotent, so the whole file can be run more than once.

-- How often the composer shows a card, and the cards the owner does not want shown again
-- (their own or the deck's: a built-in card belongs to no one, so its retirement is kept here).
alter table public.fd_settings add column if not exists prompts text not null default 'off';
alter table public.fd_settings add column if not exists retired_prompts uuid[] not null default '{}';
do $do$
begin
  if not exists (select 1 from pg_constraint where conname = 'fd_settings_prompts_chk') then
    alter table public.fd_settings add constraint fd_settings_prompts_chk check (prompts in ('off', 'sometimes', 'always'));
  end if;
end
$do$;

-- The built-in deck, made from packages/shared/src/prompts.ts (a test holds the two together).
-- A card's id is made from its words, so the same words are the same card everywhere.
insert into public.fd_prompts (id, user_id, text, is_builtin)
select md5('feed prompt: ' || t)::uuid, null, t, true
from unnest(array[
    'What can you hear right now that you had stopped hearing?',
    'What is the light doing where you are?',
    'What is the oldest thing within reach?',
    'Who was the last stranger you really looked at?',
    'What does the air smell of today?',
    'What is on the nearest windowsill?',
    'What colour is the sky, honestly?',
    'What have you walked past all week without stopping?',
    'What is slightly out of place in this room?',
    'What are your hands doing?',
    'What did someone say today that you would like to keep?',
    'What is the weather doing to people''s faces?',
    'What is growing somewhere it was not planted?',
    'What sound tells you what time it is?',
    'What is the most worn thing you own, and where is it worn?',
    'What did you overhear?',
    'What is in your pocket?',
    'What is the nearest tree up to?',
    'What is different about this street since last year?',
    'What did the last animal you saw seem to want?',
    'What is the quietest thing happening near you?',
    'What is taking longer than it looks?',
    'Whose handwriting did you last see?',
    'What is being built or taken down near you?',
    'What does your tea or coffee look like from above?',
    'What is the temperature of the floor?',
    'What is someone nearby carrying?',
    'What is written on something you are not meant to read?',
    'What is the shadow of the thing in front of you like?',
    'What in this room was a gift?',
    'What has the season changed since last week?',
    'What does your body want to tell you?',
    'What is the view from here, in one line?',
    'What looks better than it has any right to?',
    'What is the last thing you touched that was cold?',
    'What is moving that is not alive?',
    'What is on the back of the door?',
    'What have you been looking at without seeing?',
    'What would a visitor notice first here?',
    'What is the smallest thing you can see from where you are?',
    'What did this day look like a year ago?',
    'What is a kitchen you remember well?',
    'Who taught you something you still do every day?',
    'What was the first thing you bought with your own money?',
    'What did the house you grew up in sound like at night?',
    'What is a journey you would recognise by its smell?',
    'What did you believe at ten that you miss believing?',
    'Whose laugh can you still hear?',
    'What is a meal you remember more for the table than the food?',
    'What did you carry everywhere for a while, and then stop?',
    'What was the weather on a day that mattered?',
    'What is the earliest room you can picture?',
    'What did someone once say to you that turned out to be true?',
    'What is a place you can never go back to?',
    'What song is a year of your life?',
    'What did your hands know how to do that they have forgotten?',
    'Who did you sit next to, once, for a long time?',
    'What were you afraid of that turned out to be nothing?',
    'What is a window you used to look out of?',
    'What did you want to be, and when did that change?',
    'What is a walk you used to take?',
    'What was in the drawer?',
    'What is the kindest thing a stranger did for you?',
    'What did summer mean when you were small?',
    'What is something you were told not to touch?',
    'Who was your friend for one week?',
    'What was the last thing you made by hand?',
    'What did the first day of something feel like?',
    'What do you remember about a teacher''s face?',
    'What is a smell that takes you somewhere at once?',
    'What did you lose that you still look for?',
    'What is a phrase your family used?',
    'What were you doing the last time you were up this late, or this early?',
    'What is a photograph you remember that you no longer have?',
    'What was the best seat you ever had?',
    'What is a goodbye you did not know was one?',
    'What did the road to school look like?',
    'What is a book that was read to you?',
    'What was a small thing that felt enormous then?',
    'What is a day you would like to see again from the outside?',
    'What is a question you have stopped asking?',
    'What would you like to understand before the year is out?',
    'What do you think the person nearest you is thinking about?',
    'What is something everyone seems to know that you do not?',
    'What would this place be like in a hundred years?',
    'What have you changed your mind about lately?',
    'What is a thing you do without knowing why?',
    'What would you ask someone who lived here before you?',
    'What is the oldest thought you still think?',
    'What are you pretending not to know?',
    'What would you do differently if nobody were to hear of it?',
    'What is a word you like and could not define?',
    'What is something you are sure of that you could not prove?',
    'What does this week want from you?',
    'What is a door you keep walking past?',
    'What would the you of five years ago make of today?',
    'What is something small you could be wrong about?',
    'What do you wish someone would ask you?',
    'What is worth being bad at?',
    'What is a rule you follow that nobody set?',
    'Where does the time go, on the days it goes?',
    'What is the question under the question?',
    'What have you been meaning to look up?',
    'What would you like to be surprised by?',
    'What is a thing you thought was rare and is not?',
    'What are you waiting for permission to do?',
    'What does enough look like?',
    'What is a habit of mind you got from someone else?',
    'What do you keep explaining to yourself?',
    'What would you study if it did not have to be useful?',
    'What is strange about an ordinary thing near you?',
    'What will you not remember about today unless you write it down?',
    'What is the opposite of what you think, said fairly?',
    'What is a coincidence you still think about?',
    'What does the place you live assume about you?',
    'What is something you have never seen anyone do?',
    'What is a small mystery in your day?',
    'What would be different if you believed it was going well?',
    'What do you know now that you did not know this morning?',
    'What is this thought the beginning of?',
    'What would make tomorrow a little easier?',
    'What do you want to make with your hands?',
    'Where would you go if it took no planning?',
    'What are you looking forward to, however small?',
    'Who would you like to hear from?',
    'What do you want to be doing in an hour?',
    'What would you like to be better at, for its own sake?',
    'What is a conversation you would like to have?',
    'What do you want to keep exactly as it is?',
    'What would you like to stop carrying?',
    'What is a meal you want, and who is at the table?',
    'What would you do with a free afternoon and no one to tell?',
    'What do you want to say that you have not said?',
    'What would you like to learn the name of?',
    'What is a room you would like to sit in?',
    'What do you want more of that costs nothing?',
    'What would you like to finish?',
    'What would you like to begin badly?',
    'Who would you like to thank?',
    'What do you want to remember about this year?',
    'What is a walk you want to take?',
    'What would you like to be asked to do?',
    'What do you want to give away?',
    'What is something you want that you are a little embarrassed by?',
    'What would you like to hear someone say?',
    'What do you want the evening to be like?',
    'What would you like to get up early for?',
    'What is worth saving for?',
    'What would you like to see grow?',
    'What do you want to be known for by the people who know you?',
    'What would you like less of?',
    'What is a letter you want to write?',
    'What would you like to return to?',
    'What do you want to be able to say in a year?',
    'What would you repair, if you knew how?',
    'What is a view you would like to wake up to once?',
    'What do you want to try before you decide?',
    'What would you like to be surprised with?',
    'What is the next small thing?',
    'What do you want today to have been?',
    'What was the best thing you ate this week?',
    'What made you laugh when you were not expecting to?',
    'What is working well that you had forgotten to notice?',
    'What is a small thing you did right today?',
    'What is the nicest sound in your day?',
    'What did you get away with?',
    'What is a pleasure that takes under a minute?',
    'Who was glad to see you?',
    'What fitted exactly?',
    'What is a thing you own that still pleases you?',
    'What was better than you thought it would be?',
    'What is the best part of your morning?',
    'What did you fix?',
    'What is a smell you were glad of?',
    'What made the day lighter?',
    'What is a good thing about this exact time of year?',
    'What did someone do for you without being asked?',
    'What is comfortable right now?',
    'What did you see that you would have pointed at, had someone been there?',
    'What is a small luxury you allowed yourself?',
    'What turned up just when it was needed?',
    'What is the best seat in the house, and when?',
    'What did you finish?',
    'What tasted of somewhere else?',
    'What is a thing you were right to keep?',
    'What was pleasantly quiet?',
    'What did the weather get right?',
    'What made you stop for a second?',
    'What is something you are glad you learned to do?',
    'What was warm?',
    'What did you find?',
    'What is a thing you are looking after that is doing well?',
    'What was unexpectedly easy?',
    'What is the best thing about the place you are in?',
    'What did you hear that you wanted to hear again?',
    'What went quietly well?',
    'What is something ordinary you would miss?',
    'What was a kind thing you saw?',
    'What did the day give you that you did not ask for?',
    'What is one good thing, exactly as it was?'
]) as deck(t)
on conflict do nothing;

--   prompt.create  { prompt: { id, text } }
--   settings.set   { changes: { …, prompts?, retired_prompts? } }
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

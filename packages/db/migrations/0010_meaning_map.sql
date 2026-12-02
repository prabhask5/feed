-- Feed · 0010 · the constellation (spec 14): where each thought is on the sheet of meaning.
-- Every statement is idempotent, so the whole file can be run more than once; like 0009 it is
-- run again when meaning is switched on, and makes nothing where there are no embeddings.
do $do$
begin
  if to_regclass('public.fd_embeddings') is null then
    raise notice 'there are no embeddings: the constellation is left out';
    return;
  end if;

  -- A thought's place on the sheet is kept beside its embedding, not on the thought: placing
  -- two hundred thousand thoughts must not look to every device like two hundred thousand
  -- thoughts that changed. (`fd_thoughts.map_x` and `map_y`, of 0001, are not used.)
  alter table public.fd_embeddings add column if not exists map_x real;
  alter table public.fd_embeddings add column if not exists map_y real;
  alter table public.fd_embeddings add column if not exists mapped_at timestamptz;

  -- The atlas: the sample of thoughts that was laid out, and where each of them is. Every
  -- other thought is placed among these. One for each owner; laying out again replaces it.
  create table if not exists public.fd_map_atlas (
    user_id uuid primary key references auth.users(id) on delete cascade,
    model text not null,
    -- How many thoughts had been read when it was laid out: at twice as many it is laid out again.
    thoughts int not null,
    -- [{ "id": uuid, "x": real, "y": real }, …]
    points jsonb not null,
    fitted_at timestamptz not null default now()
  );
  alter table public.fd_map_atlas enable row level security;
  drop policy if exists fd_map_atlas_owner on public.fd_map_atlas;
  create policy fd_map_atlas_owner on public.fd_map_atlas
    for select to authenticated using (user_id = (select auth.uid()));
  revoke all on public.fd_map_atlas from anon, authenticated;
  grant select on public.fd_map_atlas to authenticated;
  grant all on public.fd_map_atlas to service_role;

  -- For the job: a sample of an owner's thoughts, the same sample each time it is asked for
  -- while the thoughts are the same, spread through the whole of them.
  execute $sql$
    create or replace function public.fd_map_sample(owner uuid, lim int default 2000)
    returns table (thought_id uuid, embedding text)
    language sql stable set search_path = public, extensions, pg_temp as $fn$
      select e.thought_id, e.embedding::text
      from public.fd_embeddings e join public.fd_thoughts t on t.id = e.thought_id
      where e.user_id = owner and t.deleted_at is null
      order by md5(e.thought_id::text)
      limit greatest(1, least(lim, 5000))
    $fn$
  $sql$;
  -- For the job: the embeddings of the atlas's own thoughts.
  execute $sql$
    create or replace function public.fd_map_vectors(ids uuid[])
    returns table (thought_id uuid, embedding text)
    language sql stable set search_path = public, extensions, pg_temp as $fn$
      select e.thought_id, e.embedding::text from public.fd_embeddings e where e.thought_id = any(ids)
    $fn$
  $sql$;
  -- For the job: thoughts that are not on the sheet as it was last laid out.
  execute $sql$
    create or replace function public.fd_map_unplaced(owner uuid, since timestamptz, lim int default 500)
    returns table (thought_id uuid, embedding text)
    language sql stable set search_path = public, extensions, pg_temp as $fn$
      select e.thought_id, e.embedding::text
      from public.fd_embeddings e
      where e.user_id = owner and (e.mapped_at is null or e.mapped_at < since or e.mapped_at < e.embedded_at)
      order by e.thought_id
      limit greatest(1, least(lim, 2000))
    $fn$
  $sql$;
  -- For the job: puts thoughts on the sheet. rows: [{ "id": uuid, "x": real, "y": real }, …]
  execute $sql$
    create or replace function public.fd_map_place(rows jsonb)
    returns int language plpgsql set search_path = public, extensions, pg_temp as $fn$
    declare
      placed int;
    begin
      update public.fd_embeddings e
      set map_x = (r ->> 'x')::real, map_y = (r ->> 'y')::real, mapped_at = now()
      from jsonb_array_elements(rows) r
      where e.thought_id = (r ->> 'id')::uuid;
      get diagnostics placed = row_count;
      return placed;
    end;
    $fn$
  $sql$;
  revoke all on function public.fd_map_sample(uuid, int) from public, anon, authenticated;
  revoke all on function public.fd_map_vectors(uuid[]) from public, anon, authenticated;
  revoke all on function public.fd_map_unplaced(uuid, timestamptz, int) from public, anon, authenticated;
  revoke all on function public.fd_map_place(jsonb) from public, anon, authenticated;
  grant execute on function public.fd_map_sample(uuid, int) to service_role;
  grant execute on function public.fd_map_vectors(uuid[]) to service_role;
  grant execute on function public.fd_map_unplaced(uuid, timestamptz, int) to service_role;
  grant execute on function public.fd_map_place(jsonb) to service_role;

  -- For the owner: the sheet, a page of it at a time, in the order of the thoughts' ids.
  -- Each thought is [id, x, y, day], the day counted from the first of January 1970 on the
  -- thought's own calendar (sixteen bits' worth: 1970 to 2149). One value, so that no limit on rows cuts a page short.
  execute $sql$
    create or replace function public.fd_map_page(after uuid default null, lim int default 20000)
    returns jsonb language sql stable set search_path = public, extensions, pg_temp as $fn$
      select coalesce(jsonb_agg(jsonb_build_array(p.id, p.x, p.y, p.day) order by p.id), '[]'::jsonb)
      from (
        select e.thought_id as id, e.map_x as x, e.map_y as y, greatest(0, least(65535, t.local_date - date '1970-01-01')) as day
        from public.fd_embeddings e join public.fd_thoughts t on t.id = e.thought_id
        where t.deleted_at is null and e.map_x is not null and (after is null or e.thought_id > after)
        order by e.thought_id
        limit greatest(1, least(lim, 50000))
      ) p
    $fn$
  $sql$;
  -- For the owner: when the sheet was last laid out, and how many thoughts are on it.
  execute $sql$
    create or replace function public.fd_map_status()
    returns jsonb language sql stable set search_path = public, extensions, pg_temp as $fn$
      select jsonb_build_object(
        'fitted_at', (select a.fitted_at from public.fd_map_atlas a limit 1),
        'placed', (select count(*) from public.fd_embeddings e join public.fd_thoughts t on t.id = e.thought_id
                   where t.deleted_at is null and e.map_x is not null),
        'placed_at', (select max(e.mapped_at) from public.fd_embeddings e)
      )
    $fn$
  $sql$;
  revoke all on function public.fd_map_page(uuid, int) from public, anon;
  revoke all on function public.fd_map_status() from public, anon;
  grant execute on function public.fd_map_page(uuid, int) to authenticated, service_role;
  grant execute on function public.fd_map_status() to authenticated, service_role;
end
$do$;

-- Feed · 0009 · meaning (spec 14): an embedding for each thought, and the nearest by meaning.
-- Every statement is idempotent, so the whole file can be run more than once; and it is: the
-- server runs it again when meaning is switched on, in case pgvector has been added since.
--
-- All of it needs the `vector` extension (pgvector). Where the database does not offer it,
-- nothing here is made, and the app says that meaning is not available.
do $do$
begin
  if not exists (select 1 from pg_available_extensions where name = 'vector') then
    raise notice 'pgvector is not available: meaning is left out';
    return;
  end if;
  create extension if not exists vector;

  -- One row for each thought that has been read by the model: which model, and which
  -- version of the thought, so that an edit or another model is seen as work to do.
  execute $sql$
    create table if not exists public.fd_embeddings (
      thought_id uuid primary key references public.fd_thoughts(id) on delete cascade,
      user_id uuid not null references auth.users(id) on delete cascade,
      model text not null,
      revision int not null,
      embedding vector(384) not null,
      embedded_at timestamptz not null default now()
    )
  $sql$;
  execute 'create index if not exists fd_embeddings_near_idx on public.fd_embeddings using hnsw (embedding vector_cosine_ops)';
  execute 'create index if not exists fd_embeddings_user_idx on public.fd_embeddings (user_id)';

  -- The owner reads their own; only the server writes.
  alter table public.fd_embeddings enable row level security;
  drop policy if exists fd_embeddings_owner on public.fd_embeddings;
  create policy fd_embeddings_owner on public.fd_embeddings
    for select to authenticated using (user_id = (select auth.uid()));
  revoke all on public.fd_embeddings from anon, authenticated;
  grant select on public.fd_embeddings to authenticated;
  grant all on public.fd_embeddings to service_role;

  -- What the meaning job has still to read: thoughts with words, not in the trash, that have
  -- no embedding, or one of an earlier version, or one by another model. Oldest work first.
  execute $sql$
    create or replace function public.fd_meaning_todo(model_name text, lim int default 64)
    returns table (id uuid, user_id uuid, body text, place text, revision int)
    language sql stable set search_path = public, extensions, pg_temp as $fn$
      select t.id, t.user_id, t.body, p.name, t.revision
      from public.fd_thoughts t
      left join public.fd_places p on p.id = t.place_id
      left join public.fd_embeddings e on e.thought_id = t.id
      where t.deleted_at is null
        and btrim(t.body) <> ''
        and (e.thought_id is null or e.revision <> t.revision or e.model <> model_name)
      order by t.updated_at, t.id
      limit greatest(1, least(lim, 500))
    $fn$
  $sql$;
  revoke all on function public.fd_meaning_todo(text, int) from public, anon, authenticated;
  grant execute on function public.fd_meaning_todo(text, int) to service_role;

  -- How far the reading has come, for the owner.
  execute $sql$
    create or replace function public.fd_meaning_status()
    returns jsonb language sql stable set search_path = public, extensions, pg_temp as $fn$
      select jsonb_build_object(
        'thoughts', (select count(*) from public.fd_thoughts t where t.deleted_at is null and btrim(t.body) <> ''),
        'embedded', (select count(*) from public.fd_embeddings e join public.fd_thoughts t on t.id = e.thought_id
                     where t.deleted_at is null and e.revision = t.revision)
      )
    $fn$
  $sql$;
  revoke all on function public.fd_meaning_status() from public, anon;
  grant execute on function public.fd_meaning_status() to authenticated, service_role;

  -- The thoughts nearest in meaning to one thought, from other days ("echoes").
  -- The index answers "nearest to this vector"; a few more than asked for are taken from it,
  -- because the thought itself, its own day and the trash are then left out.
  execute $sql$
    create or replace function public.fd_related(target uuid, k int default 8)
    returns table (id uuid, distance real)
    language plpgsql stable set search_path = public, extensions, pg_temp as $fn$
    declare
      v vector(384);
      day date;
    begin
      select e.embedding, t.local_date into v, day
      from public.fd_embeddings e join public.fd_thoughts t on t.id = e.thought_id
      where e.thought_id = target;
      if v is null then
        return;
      end if;
      return query
        select near.thought_id, near.d::real
        from (
          select e.thought_id, e.embedding <=> v as d
          from public.fd_embeddings e
          order by e.embedding <=> v
          limit greatest(1, least(k, 50)) + 40
        ) near
        join public.fd_thoughts t on t.id = near.thought_id
        where t.deleted_at is null and t.id <> target and t.local_date <> day
        order by near.d, near.thought_id
        limit greatest(1, least(k, 50));
    end;
    $fn$
  $sql$;
  revoke all on function public.fd_related(uuid, int) from public, anon;
  grant execute on function public.fd_related(uuid, int) to authenticated, service_role;

  -- The thoughts nearest in meaning to some words, which the server has turned into a vector.
  execute $sql$
    create or replace function public.fd_search_meaning(query vector(384), k int default 20)
    returns table (id uuid, distance real)
    language sql stable set search_path = public, extensions, pg_temp as $fn$
      select near.thought_id, near.d::real
      from (
        select e.thought_id, e.embedding <=> query as d
        from public.fd_embeddings e
        order by e.embedding <=> query
        limit greatest(1, least(k, 100)) + 20
      ) near
      join public.fd_thoughts t on t.id = near.thought_id
      where t.deleted_at is null
      order by near.d, near.thought_id
      limit greatest(1, least(k, 100))
    $fn$
  $sql$;
  revoke all on function public.fd_search_meaning(vector, int) from public, anon;
  grant execute on function public.fd_search_meaning(vector, int) to authenticated, service_role;
end
$do$;

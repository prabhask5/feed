-- Feed · 0014 · places and settings are told of as they change, as thoughts are (spec 22).
do $do$
declare
  each text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    return;
  end if;
  foreach each in array array['fd_places', 'fd_settings'] loop
    if not exists (
      select 1 from pg_publication_tables
        where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = each
    ) then
      execute format('alter publication supabase_realtime add table public.%I', each);
    end if;
  end loop;
end;
$do$;

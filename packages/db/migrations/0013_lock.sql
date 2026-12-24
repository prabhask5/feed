-- Feed · 0013 · the lock is off until the owner switches it on (spec 05).
-- An instance that is in use keeps the lock it has: where no setting was ever changed there is no
-- row yet, and five minutes, the default until now, is written down for it before that goes.
do $do$
begin
  if (select column_default from information_schema.columns
       where table_schema = 'public' and table_name = 'fd_settings'
         and column_name = 'lock_after_s') = '300' then
    insert into public.fd_settings (user_id)
      select distinct user_id from public.fd_devices
      on conflict (user_id) do nothing;
    alter table public.fd_settings alter column lock_after_s set default null;
  end if;
end;
$do$;

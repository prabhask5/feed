-- Feed · 0011 · clients that are not browsers (spec 22): a third kind of device, one that
-- keeps its own tokens. Every statement is idempotent.
alter table public.fd_devices drop constraint if exists fd_devices_kind_chk;
alter table public.fd_devices
  add constraint fd_devices_kind_chk check (kind in ('web', 'pwa', 'client'));

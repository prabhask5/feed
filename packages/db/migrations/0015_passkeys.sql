-- Feed · 0015 · the sign-in log knows of passkeys (spec 05).
alter table public.fd_auth_events drop constraint if exists fd_auth_events_kind_chk;
alter table public.fd_auth_events add constraint fd_auth_events_kind_chk check (kind in (
  'passcode_success', 'passcode_failure', 'passcode_locked', 'passcode_changed', 'passcode_reset',
  'passkey_success', 'passkey_failure', 'passkey_added', 'passkey_removed',
  'signed_out', 'signed_out_everywhere', 'device_revoked', 'token_created', 'token_revoked'));

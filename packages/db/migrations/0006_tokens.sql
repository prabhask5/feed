-- Feed · 0006 · the words of a text, as search sees them (spec 11): lower-cased, without
-- their accents, split wherever there is something that is neither a letter nor a digit.
-- The same rule, with the same character classes, is in packages/shared/src/search/fold.ts;
-- a parity test holds the two together on one set of fixtures.
-- Every statement is idempotent, so the whole file can be run more than once.

create or replace function public.fd_tokens(body text)
returns text[] language sql immutable parallel safe as $fn$
  select coalesce(array_agg(left(word, 64) order by n), '{}')
  from regexp_split_to_table(
    lower(public.fd_unaccent(body)),
    '[\u0001-\u002f\u003a-\u0040\u005b-\u005e`\u007b-\u00bf\u2000-\u206f\u3000-\u303f]+'
  ) with ordinality as found(word, n)
  where word <> '';
$fn$;
revoke all on function public.fd_tokens(text) from public, anon;
grant execute on function public.fd_tokens(text) to authenticated, service_role;

# 24 — The connection

`/settings/connection` answers three questions: is this device in step with my Supabase, how fast is it, and what went wrong. It is Stellar's page of the same name, set as Feed's.

## What it shows

- **One sentence for all of it**, first: _All is well._, or the one thing that matters most of what is wrong: no signal, a server or a Supabase that does not answer, `RESET_PASSCODE` left on, tables that are behind, changes that were refused, live updates that are not heard.
- **The wire**: the double rule of the front page, from this device to the owner's Supabase. Ink runs along it for whatever has gone over it since the last look (three at most, so that a busy minute is not a blur). It comes apart into dots when nothing answers.
- **Four dials**: whether the database answers and how long it usually takes; whether live updates are heard, and when the last one was; what is waiting to be sent; how many devices are signed in. A full dot is well and an empty one is not: a color alone never says it.
- **How long it takes**: a column for each of the last forty requests. A column is as tall as the root of its time, so that one slow answer does not flatten the others. One that failed is an empty column.
- **The tally** since Feed was opened: requests, failures, bytes sent and received, as they are before anything packs them.
- **The tape**: the last forty requests, newest first, printed as they come: when, what, how it was answered, how long it took.
- **On this device**: thoughts, places, what was thrown away, what the server refused, and how much room it all takes.
- **Your Supabase**, as the server sees it: where it is, how fast it answers, the version of its tables, how they are kept up to date, where the secret is from that the saved keys are locked with, and whether this device's clock is right. If `RESET_PASSCODE` is still set, it says so.
- **What went wrong**: the last eight failures. Not there when there are none.

## What it does

- **Test it** asks the server to check the saved connection again, with the checks of setup: that it is reached, that it takes each key, that its database answers and that it tells of changes. Each is stamped as it is told, a failed one is struck out, and one sentence says what to do about it.
- **Update the tables** brings them up to date. Where the server has no way in to do that, the SQL is given on a coupon to run by hand, as in setup.
- **Copy a report** takes all of the page along as text, for whoever is asked for help: the versions, the times, the counts and the last failures. There is no key, no thought and no place in it.

## Rules

- **It only looks.** The counting is done where the requests pass (`Wire`, `packages/local/src/wire.ts`), in the worker that syncs: a few assignments for each. Looking asks nothing of the owner's Supabase that syncing would not have.
- **Only while it is seen**: the worker is asked once a second while the page is on screen, and not at all from any other page.
- **No key and no thought is on it.** A request is noted with its path alone, without what was asked for, and the server's answer names no key. It is held in memory, and is gone when Feed is closed.
- What goes to Feed's own server (a token renewed) is counted with the rest: without it nothing reaches Supabase.
- Everything it shows is there from the start at its own size, so nothing moves when an answer comes. With reduced motion the words and numbers change and nothing runs.
- Every state of it is in the demo's journeys: busy, dead, not answering, tested well and badly, tables behind, tables by hand, and a reset left on.

## Acceptance criteria

- [x] The dials, the tape and the live updates are of the real connection; without signal it says so, and is well again after it. (`tests/e2e/settings.spec.ts` "the connection shows what goes over the wire")
- [x] The test stamps every check, and the tables are brought up to date. (`tests/e2e/settings.spec.ts` "the connection is tested one thing at a time")
- [x] The sentence and the report say how it is, and the report holds no key and no thought. (`tests/e2e/settings.spec.ts` "a report of the connection can be copied")
- [x] Nothing is asked once the page is left. (`tests/e2e/settings.spec.ts` "the wire is looked at only while its page is")
- [x] The server tells it to the owner alone, and without a key. (`tests/e2e/client-resources.spec.ts`)
- [x] What is counted is what went by: bytes, failures and why, losses, and what was refused; no more than forty are kept. (`tests/unit/wire.test.ts`)
- [x] Every scene of it comes to what it is about. (`tests/e2e/demo.spec.ts`)

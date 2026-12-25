# 01 — Product

## Who it is for

One person who has passing thoughts and wants to keep them: without deciding anything, without waiting, and without being asked for more than the words. It is a private object, not a productivity tool and not a social feed. There are no scores, no reminders and nothing that nags.

## The experience in one paragraph

You tap the icon, and there is a blank sheet and a cursor. You write a line and press **Print it**. A roller inks it, it flies into today's paper, and the next blank sheet is already there. That is all there is to do. Whenever you like, today's paper is one press away: the thoughts of a day are that day's newspaper, the newest as its lead under a picture of the sky it was written under. Yesterday's shows beneath it. Every paper so far lies in a rack, where a story is found as you type. On the back page your year is a crossword, with a clue or two about you. All of it works with no signal.

## Screens

Everything is one page of the browser, and each screen is a sheet on it (spec 23). The addresses are served the same page, which reads them on the device: the server is never told which day or story is looked at.

| Screen         | Address                       | What it is                                                       | Spec               |
| -------------- | ----------------------------- | ---------------------------------------------------------------- | ------------------ |
| Write          | `/`, `/new?text=…`            | The blank page. What Feed opens to                               | 08                 |
| The paper      | `/paper`, `/paper/2026-12-23` | A day's thoughts, laid out as a newspaper                        | 07                 |
| A story        | `/t/:id`                      | One thought: correcting it, making it the lead, throwing it away | 07                 |
| Papers         | `/papers`                     | Every day that has a paper, and search                           | 11                 |
| The back page  | `/back`, `/back/2025`         | The year as a crossword                                          | 12                 |
| Settings       | `/settings`, `/settings/…`    | Night, place, weather, the lock; and a page each for the rest    | 05, 10, 13, 15, 24 |
| The lock       | over whatever was opened      | The passcode, in squares                                         | 05                 |
| Sign-in, setup | `/signin`, `/setup`           | The same squares; and three sheets, once                         | 05, 18             |
| Demo           | `/demo`, `/demo/…`            | Demo mode: the whole app on invented things, and "Show me"       | 18                 |

On a computer (from 900 px) the blank page stays on the left, beside whatever is on the right.

Getting about: each sheet has a bar with the ways on from it. A swipe to the side on a paper goes to the day before or after, pulling a paper down brings a blank sheet, and the browser's own back works everywhere. With a keyboard: `N` a new thought, `T` today's paper, `P` papers, `B` the back page, `/` finds a story, the arrows go a day, `Escape` goes back.

## Words

- A **thought** is what is written. On a paper it is a **story**, and the newest, or the one chosen, is the **lead**.
- A **paper** is one day of thoughts, in the time zone they were written in.
- To **print** is to keep a thought. An **edition** is also a version of the app: "A new edition is ready."

Copy voice: short, calm, sentence case, no exclamation marks and no productivity language ("streak", "goal"). What went wrong is said in a sentence, with what to do about it.

## What it does not do

Pictures and other attachments, more than one user, sharing, comments, reminders, summaries or anything else made by a language model. Thoughts are words.

## Acceptance criteria

- [x] Every screen in the table is reachable from the others and has an end-to-end test of its main path. (write: `tests/e2e/write.spec.ts`; the paper and a story: `paper.spec.ts`; papers, search, the back page: `papers.spec.ts`; settings: `settings.spec.ts`, `place.spec.ts`, `archive.spec.ts`, `shortcut.spec.ts`; the lock, sign-in and setup: `lock.spec.ts`, `auth.spec.ts`, `setup.spec.ts`; the demo: `demo-only.spec.ts`)
- [x] The keys do what is said above. (`tests/e2e/paper.spec.ts`)
- [x] The copy rules are checked over every piece of text that can be shown. (`tests/unit/copy.test.ts`)

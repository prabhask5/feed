# 12 — The back page

What the thoughts of a year add up to, for fun and for nothing else. The year is a crossword: 21 squares across, one for each day so far, from the first of January. A white square is a day with a thought in it, a black one was quiet, and today's is in the day's ink. A white square opens its day. The grid is as many rows high as the days need: from the 358th on that is eighteen.

Under it are **three clues** about the owner, answered in squares. They are solved in front of whoever comes to the page, each time: the letters drop into their boxes, clue after clue. Which three is decided by the date, so they are the same all day and others tomorrow. There are none before ten thoughts.

| Clue                                   | Answer, and the note beside it                    |
| -------------------------------------- | ------------------------------------------------- |
| Your busiest day of the week           | WEDNESDAY, 77 of 406                              |
| The hour your head is loudest          | ELEVEN, 51 came after 11 pm                       |
| Where most of it happens               | HOME, 201 of 406. Only when places are known      |
| Your fullest month                     | OCTOBER, 46 thoughts                              |
| The sky you think best under           | CLEAR, 160 of 406. Only when the weather is known |
| The word you keep coming back to       | UMBRELLA, in 9 thoughts. Never a common word      |
| Where your longest thought was written | TRAIN, 68 words. Only when its place is known     |
| Your longest quiet spell               | TWELVE, days, in July                             |

The year at the top is pressed to go back to the one before, as far as there are thoughts, and from the first to this one again.

It is counted in a worker (`workers/back.worker.ts`) by one function (`packages/shared/src/edition/back-page.ts`), which also answers the API.

## Acceptance criteria

- [x] The numbers are right: they are counted a second time, another way, on invented years. (`tests/unit/edition.test.ts`; against the database and the API: `tests/e2e/papers.spec.ts`, `tests/e2e/client-reading.spec.ts`)
- [x] Squares lead to their days with a finger and with the keys; quiet ones stay shut. (`tests/e2e/papers.spec.ts` "the year is a crossword")
- [x] All three clues are solved on every arrival. (`tests/e2e/papers.spec.ts`; `tests/board/motions.spec.ts`)
- [x] Too few thoughts have no clues, and the year is pressed to go back one. (`tests/e2e/papers.spec.ts`)

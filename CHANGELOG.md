# Changelog

Notable changes to Feed. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Feed is deployed from `main`. `GET /api/v1/instance` says which version runs.

## 2.9.5, 1 January 2027

### Fixed

- While Supabase starts, or something in front of it answers in its place, nothing is taken for done that is not. An export through the API is never empty by mistake, an edit that was not saved is not answered with "saved", and a list is not shown as empty: the answer is that Supabase could not be reached.
- Signing out, here or everywhere, signing a device out, and choosing a new passcode after `RESET_PASSCODE` say that they are done only when Supabase has said so. Where a part of it failed, trying again does the rest.
- An app with a session is no longer told that it has ended when the auth server could not be asked.
- A place that could not be read for a moment is no longer said not to exist.

## 2.9.4, 31 December 2026

### Fixed

- Two taps or two fingers no longer zoom Feed, and a phone shows it upright only.
- Started from the Home Screen, there is no black or white moment before the page. iOS shows Feed's launch picture for the first time; an app that is there already shows it once it was removed and added again.
- A new owner with a slow server is led to the page to write on, and not to an empty paper.

## 2.9.3, 31 December 2026

### Fixed

- Opened with no signal, the small sign for it no longer flashes up before the message.

## 2.9.2, 31 December 2026

### Added

- For whoever works on Feed: stand-ins for the geocoder, the weather and a Supabase, which fail on request ([`dev/README.md`](dev/README.md#stand-ins)), and one command that sets Feed up on the local stack and fills it with invented thoughts.

### Changed

- A Supabase that is still starting, or busy, is said to be that while setting up, in the demo too. It was said to be no Supabase, or to have refused the key.

### Fixed

- One bad answer from the geocoder no longer keeps the other places from getting their closer names, or the thoughts of that hour from getting their weather.
- A weather service that refuses to answer for an old day no longer settles that the day had none.
- `pnpm dev` hands on the settings in the environment to the app. Turborepo kept them back.

## 2.9.1, 31 December 2026

### Changed

- Setting up calls the two keys what Supabase calls them now, _publishable_ and _secret_, with the older names (anon, service role) beside them. Keys of either kind are taken, as before.
- The guides for [running Feed](docs/deploy.md) and for [working on it](docs/development.md) begin at the beginning: what is needed, where each key is found, HTTPS, a Supabase on the same machine, updating. [`CONTRIBUTING.md`](CONTRIBUTING.md) says how a change goes.

### Fixed

- `pnpm dev` writes no files of its own into the repository.

## 2.9.0, 30 December 2026

### Added

- No wait is silent. Whatever asks the server has ink running along its foot until the answer is there: signing out a device, making or stopping a token, passkeys, the passcode's squares, setting up, _Test it_, _Try now_, _Open it_, the first version of a story, bringing in and taking out. A line that is being taken away is struck through meanwhile.

### Fixed

- _Try now_ stays, with what it says, for as long as the server does not answer. The message went, and the sign said that there was no signal.
- After a correction the page is where the corrected words are. Below the head of a long story it was at its foot.
- A correction that Feed was closed on, or locked, goes on at the word that was being written.
- A paper does not lay itself out anew without a word when another device throws away what was printed here.
- A correction with no words in it shakes its head, as an empty page does.
- Opened again at night from the Home Screen, Feed is dark from the first moment. For a moment it could be seen in its day colours.
- What is behind a question is dimmed up to the clock, too.
- _Nothing printed mentions_ is seen whole with the keyboard up.
- A correction goes from its field to the new words. The old ones were seen for a moment in between.
- A word in the middle of a longer story is corrected where it is read: _Edit_ leaves the page where it is (it went to the last line), and what is written stays in sight, above the key.
- With a keyboard, a letter that is typed beside the field of a correction no longer goes to another page, and the correction with it.
- A phrase in the quotation marks that an iPhone writes, “like these”, is searched for as a phrase.
- A correction that the server refuses is spoken of while its story is open, too.
- The number of today's thoughts goes from one to the next, and is never both for a moment.
- A phrase that is found over two lines is marked on both.
- A story of another day that was corrected today says so: _today at 4:30 pm_.
- A corrected story is torn up as it is when it is thrown away, with its first version open or not.
- A long address in what would be brought in stays on the page.
- Setting up that goes on with saved keys ticks what is left to do, and not three things that it does not look at.
- A demo that is loaded again in the middle of a journey goes on from the beginning of its part.
- The API takes a file of up to 20 MB, as it says (it was cut at ten), names a time zone it does not know, and says in plain words why a thought is refused.
- Going back under the lock is no error in the browser's console.

## 2.8.3, 30 December 2026

### Fixed

- A paper, a long story and the back page begin at their beginning when they are gone to. After something else had been read half way down they opened there, and a thought just printed could be out of sight. Going back still finds the page as it was left.
- A correction that is being written is kept as the draft is: it goes on where it was after the lock, or after Feed was closed on it.
- A crossword that is being drawn while its year is still brought in ends as the whole year. It could stay black.
- The second of two thoughts thrown away one after the other can be had back for six seconds too.
- The lock and the sign-in have all of their keys on a phone that is on its side.
- The API brings in files of more than a hundred thoughts, which it refused, and its errors are never a web page. Bringing one in within the app always worked.
- A long list of devices or tokens is there within a second.
- _Make it the lead_ is not offered on the story that leads its day, wherever it was opened from.
- _Back online_ says how many changes went, corrections and what was thrown away among them, as _No signal_ says how many wait.
- A message about the signal is not taken away by the one before it.
- The second press on _Print the correction_ does nothing to the story that leads its day either.
- Where Supabase takes a live connection and then cannot serve it, a device waits longer each time before it asks again. It asked every second.
- A story says when it was corrected on every device, and of its last correction.
- The night switch is over as soon as it is pressed, and night spreads after it.
- `is:night` finds what was written late on the device too.
- Each line of About is on a line of its own on a computer.
- A message that something was thrown away goes when it is had back in another way.
- What is long is shown by its beginning under _Thrown away_.
- The back page names a place only when a tenth of the year was written there, and writes every large number alike.
- A story's length does not count emoji as words, and is written like every other number.
- Escape folds the demo's sign wherever the cursor is, and does nothing else then, and `/settings/passcode/new` is a page that was never printed.

## 2.8.2, 30 December 2026

### Changed

- The second press of a double one does nothing to a key that has taken the place of the first: a correction printed twice made its story the lead, and one thrown away twice led to the back page.
- Setting up says in plain words what is wrong, also when something that is no Supabase answers, and looks at the connection string as it is left. What it said goes when something is changed.

### Fixed

- Going back while a correction is being written goes back, and leaves the story as it was.
- On a computer the way back from Papers and the back page leads to the paper again.
- A thought that is too long says so in words, where it is seen, and is not spoken of once it has been thrown away.
- The demo does not say that a new edition is ready when it is opened for the first time.
- A message is over none of the keys of a story on a computer, nor of those a passcode is chosen with.
- On a computer the blank page opens beside whatever is behind the lock.
- The night switch can be pressed again while night still spreads.
- What is brought in from a file without dates is never put later than the file.
- A day that there is not is a page that was never printed.
- The demo can be open in several tabs. Three of them answered each other without end, until the browser gave up.
- In the demo nothing is missing after signing in on the train, _Touch to go on_ goes away by itself, and the space bar goes on being a touch after the bar is folded.

## 2.8.1, 30 December 2026

### Changed

- `in:` finds a month or a day of one year too (`in:2026-12`, `in:2026-12-29`), and `is:night` finds what was written late and says nothing of where.
- A year with few thoughts in it that is over says so, and no longer that it is too early.

### Fixed

- At midnight the day turns while Feed is open. A computer kept yesterday's paper beside the page, and an iPhone yesterday's colour behind the clock.
- _Open it_ takes a new edition also in the first window that ever opened Feed on a device. There it did nothing.
- A device's first papers no longer break the page when all of them come while it is still sliding in.
- What is written in Hebrew, Arabic and the like is set from the right.
- On the narrowest phones, and with the display enlarged, no line runs into another or out of the page.
- While the bar of a journey is open, the cursor is not drawn over it.
- What is written ends above a message, and not under it.
- The API's description says what `POST /places` answers.
- A story that is thrown away on another device while it is open says so, and a correction of it brings it back.
- What another device wrote while a correction was being written is kept as changed on two devices, and it is said.
- The first version of a story is there with no signal, also of one that was never sent, and the list has every version at once.
- A full device says so with no signal too.
- Night spreads over the page from its switch again.
- After signing in the page opens on paper. There was a white page for a moment.
- The page no longer jumps to the side as a headline finds its size.
- Devices, tokens and passkeys are read again when there is signal again.
- What is said of a file that is brought in stands under its own key.
- _That was another one_ stays long enough to be read.
- A paper of another year has its date on one line under the one after it.
- The hour beside a line of Hebrew or Arabic reads the right way round.
- As a story closes no line stays across its words.
- A letter that is typed as a thought is being printed is of the next one.
- On a computer the press no longer comes when all papers are here already.
- _Touch to go on_ is over the keys of the page and not on them.

## 2.8.0, 30 December 2026

### Changed

- Feed has a new icon: the edition itself, two sheets of paper with the F of the name. On a Home Screen it is on black; in a browser's tab there is nothing behind it. An app that is on a Home Screen already keeps the old one until it is removed and added again.
- Feed opens with it: the two sheets are there, and the F is struck on the upper one.

## 2.7.5, 30 December 2026

### Changed

- The pages of the demo are the live ones to the point: nothing on them is moved down for the demo's sign any more, and the settings read the same.
- All of the demo's own floats over the page and collapses to one small dot in its margin: the sign, the list of the journeys, and the bar of the one that plays.

### Fixed

- A journey stays in the light or dark you have. It no longer turns light as it begins, but for the two that are of the night.
- _Sign out everywhere_ is centred where it takes two lines.

## 2.7.4, 29 December 2026

### Changed

- What is at the foot of a page rides up on the phone's keyboard and down behind it, and is as far from it as from everything else.
- A story that makes room for another goes over the others on paper of its own: their words are not read through each other.
- An app without a lock no longer covers itself as it is left, which was seen as a flash on coming back.

### Fixed

- The papers on the line move again, and the cat looks after them, while the whole app is on its way.
- A message and _No signal_ stand as close over the key with a keyboard up as without one, and not on the words that are being written.
- Coming back to the app on an iPhone no longer shows a page with black above and below it.
- While setting up, what is wrong with a field is said once there is room for it, and not over the next one.
- The demo's sign stands above the head of a page on a computer too.
- One line and not two under _Closer names_.

## 2.7.3, 28 December 2026

### Fixed

- Feed on an iPhone's Home Screen no longer has the night's colours after coming back to it by day.
- On a Home Screen the demo's sign stands above the date, and no longer on it.
- A page that iOS moves as its keyboard comes up stays where it was.
- A jump in a journey waits for what it needs: for a file that is still brought in (_Making it yours_), and for the journal to be on the new phone (_Another device_).

## 2.7.2, 28 December 2026

### Fixed

- In Safari on an iPhone a journey no longer pushes the page up under the clock.
- The triangle beside what can be opened is Feed's own: an iPhone drew it as a blue emoji.

## 2.7.1, 28 December 2026

### Added

- The guide for an iPhone app and `/api/v1/openapi.json` say what every operation of `/sync/push` has in it, and what rows `/sync/pull` brings.

### Changed

- What is wrong with a request is said in a sentence that can be shown: _“body” is missing._
- A jump in a journey is up to three times as quick.

### Fixed

- A keyboard that is up before the page is ready no longer covers _Print it_ (Safari on the iPhone).
- A journey that is stopped in the middle of something no longer goes on with it.
- _Use a passkey_ and _Go on with…_ are light, as they were drawn.
- Going on to the next part while the press runs no longer waits ten seconds.

## 2.7.0, 28 December 2026

### Added

- **The journeys show all of Feed**: every page, message and movement is in one of them, and a test fails when something is not. New in them: a wrong address while setting up, coming back to it half way, a passcode changed on another device while there is no signal, an old phrase, a passkey that fails, a token without signal, your own server being away.

### Changed

- The page of single movements (`/design/press`) is gone: it is all in the journeys.
- Setting up says that the tables are made when one goes back to its first page.
- Setting up is as wide on a computer as it was drawn, in the middle of the page; on a phone its keys are at the foot. On the pages of the settings and in a question, only the key that is meant to be pressed has a colour.

### Fixed

- A thought that is thrown away is always seen to be torn, on a slow device as well.
- The line over the keys no longer shows through under a message.
- Coming back to a setup that is half done, the first digit typed is heard, and the empty form is not seen first.
- Without live updates Feed says how often it asks instead: every thirty seconds.
- A day that cannot be read no longer takes the words of its whole month off the papers.

## 2.6.0, 28 December 2026

### Added

- **Feed opens**: an F is struck, and its ink opens onto the page. The page has the cursor meanwhile, and a key or a touch ends it. It is seen when Feed is started, not when it is loaded again.
- While the whole app takes long to come to a page there is a cat to look at.
- **An address that leads nowhere** says so, with a way to the front page. It was the server's own bare page before.
- **A page that breaks** takes only itself with it, and can be tried again. The rest of Feed goes on.

### Changed

- An address of the API that is none is answered with `404` and an error in JSON.

## 2.5.0, 28 December 2026

### Added

- **What Feed says by itself** is one box over the keys: with _Undo_ for six seconds and a line that runs out, or until you answer. It now also says when your server does not answer while there is signal, and when the same thought was changed on two devices.
- **No signal** is said once. A small sign stays, with how many changes wait.
- What changes from another device has a light around it for a moment.

### Changed

- With no answer Feed tries again after thirty seconds at the latest, not five minutes.
- **Signing out with no signal** clears the device at once, and the server is told when there is.
- A window never loads a new edition by itself, not even when you took it in another one.
- In the API, a stream ends the moment its token is stopped, and every 429 and 503 says when to ask again.

## 2.4.0, 28 December 2026

### Changed

- **Setting up** checks each field as you leave it and says what is wrong in words. It has a way back that loses nothing, and says what is left to do on your server: switch off sign-ups in Supabase, and back up `/data`.

## 2.3.0, 28 December 2026

### Added

- **API tokens** have a page of their own in Settings. A new one is shown beside your address, each with a sign that copies it: the two things an iPhone app asks for.
- **About**, in Settings: which version runs, the API's description and the source.
- **Connection** begins with one sentence for all of it, and copies a report for whoever helps you.

### Changed

- **What cannot be undone is asked first**, in a window with one red key: signing out a device or all of them, stopping a token, removing a passkey, deleting for good.
- _Write from anywhere_ keeps the Shortcut.

## 2.2.0, 28 December 2026

### Added

- **Passkeys**: Face ID, Touch ID or a security key open Feed beside the passcode, for whoever wants one. Add them in Settings, under Passcode.

### Changed

- **The passcode's page has no words**: a newspaper stand whose shutter goes up with each digit, the squares and the keys. A passcode is six to twelve digits; whoever had a phrase is let in with it once more and chooses a passcode then. After five wrong tries the wait is counted down.
- An API token can no longer sign a device out or stop a token.

## 2.1.0, 27 December 2026

### Changed

- **The bar of the demo's journeys** is a player's. Its line is cut into the parts of the journey, each as long as it really takes, and fills with the time. Touch a part, or draw a finger along the line, to go there; back goes to the beginning of a part first, and then to the one before. It folds up into a small ring, and lies over the page, which no longer makes room for it. At the end of a journey the next one begins.
- A first sync puts a lifetime of thoughts on the device faster.
- A browser's tab says _Feed_, on every page, and _Feed demo_ in the demo.
- Feed has version numbers from here on.

## December 2026: after the first days of The Edition

### Added

- **Real time through the API.** A program with nothing but Feed's address and an API token hears of every change as it happens (`GET /api/v1/live`), which is what a native iPhone app needs: [`docs/iphone-app.md`](docs/iphone-app.md).
- **Connection**, in Settings: a wire room for your Supabase. Ink runs along the wire for each request, a tape prints what was asked and how it was answered, dials say whether the database answers and live updates are heard, and one key tests all of it. Its tables can be brought up to date from there. Every state of it is in the demo.
- **Demo mode** is opened with a key in Settings, and is the whole app: devices, tokens, the passcode, the lock and the sync are in it, on an invented server. A slip at the head of the page says that it is the demo and leads out of it.
- **Journeys** in the demo play all of Feed by themselves, slowly: setting it up, an ordinary day, looking back, a train with no signal, another device, every setting, your Supabase, and all of it again by night. Each is one walk through the app, by pressing what is on the page, with a line that says what is going on. A touch has it stand still, in the middle of a movement as well.
- The next paper lies against the one a finger pushes aside.
- On a Home Screen the demo is an app of its own.
- A gate in front of Feed, such as Cloudflare Access, need only leave out `/demo` and `/api`. New editions reach an app on a Home Screen even when the gate has shut.

### Fixed

- **On an iPhone, leaving the demo ended on an empty page** until the app was closed. The page that had been left kept its hold on the thoughts of the device, and the next one waited for it.
- **In Safari the line at the head of a page was never dotted with no signal, and no ink ran along it** when something was sent: Safari cut both off.
- On an iPhone the strip behind the clock is always the colour of the paper, and nothing at the head of a page is blurred by the soft edge that iOS 27 gives it.
- While a journey plays, an iPhone's own keyboard no longer comes up over it, no cursor blinks through the sheet with its name, and the page is not moved up under the clock.
- A story opened from the search came up behind the papers, which flashed over it when it had landed.
- Signed in, the page no longer shows for a moment before it opens out of the squares.
- At night a new picture no longer begins as a bright field.
- A story that closes takes its earlier versions with it, and a long thought is printed from where it stands.
- The place on the papers changes at once when it gets another name, and so does the line on the blank page.
- A story keeps its line breaks, and "Leave it as it was" is where one can press it with the keyboard up.
- While a paper is pushed aside and let go it no longer jumps back for a moment.
- Lines that go from a page fade in their own look, and what stood under them closes up instead of jumping.
- With no room left on the device, what it says fits the page.
- A file that cannot be read says why at once.
- In a check of the connection a mark in a square always means that it is so.
- A device that is signed in at night no longer gets light for a moment.
- On a phone, the paper opens at its whole height also when the keyboard was up, and with nothing black under it.
- A word with no end to it no longer runs off the page.
- While it is set up, Feed no longer empties the form that has just been accepted.
- Pressed quickly, the keys no longer lead past the page that was asked for, or out of Feed.
- A place that is renamed and a setting that is changed reach other devices at once, as thoughts do, in the app and through the API.
- The letters of a clue fit their boxes in a narrow window, large numbers have their comma, and the dates of a file that is brought in are written out.
- Bringing in and taking out, in the demo, were of the real journal on a device that had one. They are the demo's.
- The night edition and the place, switched in the demo, changed the device's own setting.
- An export that takes long no longer pushes the page down when it is ready.
- **Feed no longer signs a device out by mistake.** A device that missed two answers in a row was taken for a thief, and one refusal from a busy Supabase was enough to end its session. The server now keeps each browser's session, and only the auth server's own word ends it. Nobody has to sign in again for this.
- The back page has all of the year on it from 24 December on: its eighteenth row was squeezed in with the others, and a square opened another day than its own.
- Turned over in Firefox, the paper no longer shows the keys of its other side, mirrored, until it has landed.
- "Sign in to send…" no longer flashes up at the first change after signing in again.
- On a computer a slip no longer lies on the keys of the paper.
- The press of the first time on a device could be taken away again just before it came up.
- A note that has faded is gone, and does not flash up again for a moment; nor do the squares of the lock when they turn away.
- Older months on the wall of papers no longer stay empty now and then, when the browser was busy as it opened.
- The picture of a day costs a third of what it did to draw.
- The line to make a token is whole again, and choosing a file has the hand of a button.

### Changed

- **A page now covers the one before it.** It comes from the left, on a computer from under the blank page, and slides over the old one, which stays put and dims. Nothing slides out any more. A day you swipe to comes from the side of your finger.
- **On a computer a paper fills its page before it scrolls.** Stories go wherever there is most room; as the day fills, the picture gets lower and older thoughts shrink to a line.
- **Every picture is as wide as its page**, the empty newsstand and the cat's other places too.
- The note after an action lies level with the keys, in the empty space beside them.
- Devices and tokens have their places on the page from the start, and are printed there when your server answers.
- A new token is a coupon to cut out.
- **The passcode is chosen and changed on the squares it is asked for with**, when setting up too.
- **The lock is off until you switch it on.** A Feed that is in use keeps the lock it has.
- The clues of the back page are always solved, and their letters drop into place every time you come to it.
- The lead of a day no longer has a key that says so; making another thought the lead is how it changes.
- On a computer the count above the blank page is only a count: the paper is beside it.
- An export speaks of drawings only when you have some.

### Removed

- Face ID and Touch ID. The passcode is the way in.

## December 2026: The Edition

### Changed

- **All of it looks and moves anew.** The thoughts of a day are that day's newspaper: the newest is its lead, under a picture printed in dots, and the rest are stories. Every day of the week has its own paper and ink, and by night the paper goes dark.
- **Feed opens to a blank page**, and nothing else. Print it, and the thought is inked and flies into today's paper; the next page is already there.
- Pinning a thought now makes it the lead of its day, and a day has one.
- The trash is "Thrown away", in Settings. The passcode is typed into squares, and is checked as the last one is filled.
- A new edition of the app says that it is ready, and comes in when you ask for it or the next time Feed is opened.
- One container image. The `Dockerfile`'s stage `lite` is gone; the default one is what to build.

### Added

- A page for each thought, with its earlier versions; every paper so far in a rack; search as you type from there; the back page, where the year is a crossword with three clues.
- On a computer the blank page stays beside the paper, and keys lead everywhere: `N`, `T`, `P`, `B`, `/`, the arrows, `Escape`.
- `GET /papers/:day` and `GET /back-page/:year` in the API: a day as the app lays it out, and a year's crossword and clues.
- The first time on a device, a press brings your papers in while you write.

### Removed

- Drawing. The drawings you have are kept, on their stories, in the export and through the API.
- The feed as one endless page, with its ruler and calendar; the almanac and the printed year; the doorways (on this day, riffle, map, clock, index, word lens, threads); answering a thought; prompt cards; the daily nudge; finding by meaning. Their routes in the API went with them, and migration 0012 drops what they kept for themselves. Every thought stays as it was written, with what it answered and the card it was written under still in the export.
- Choosing the moment or the place of a thought by hand, in the app. The API still can.

## December 2026: the sketchbook

The first Feed: a journal on your own Supabase, with setup in the browser, a passcode, a lock on each device with Face ID, thoughts kept on the device first and sent once, place and weather, search, import and export, an API for other programs and for whole clients, the iOS Shortcut, and an app for the Home Screen that works with no signal. All of that is still here.

# What moves in Feed

Every movement is drawn from the time alone (`draw(at:)`, a progress from 0 to 1, or a date), so that each moment can be asked for, and a movement can be broken off or turned round where it is. With Reduce Motion or `-still` everything is at its end at once.

## Sheets of paper: `Press`, `PressStage`

One `Press` for the app. `PressStage` holds the pages, **without** the bar and the round keys: those stay outside, above it. What flies is a picture of the page, in one Metal scene that exists only while it flies.

```swift
@State private var press = Press()

PressStage(press) { CurrentPage() }        // the whole screen, edge to edge

await press.go(.unfold(from: tile), paper: thatDay) { place = .paper(day) }
```

The closure changes what is shown; the press takes the picture before and after it. It is called once, always.

| Way | When |
|---|---|
| `.unfold(from:)` | A paper opens out of a tile, a key or the squares of the lock. The place is in the stage's own coordinates (`.named(Press.space)`) |
| `.foldOnto { rect }` | It goes back onto its tile, which is asked for after the change |
| `.turnOver(toBack:)` | Front page and back page |
| `.cover` | A page covers another, from the left, both ways: Settings and its pages, Today from another day |
| `.leaf(.older)`, `.leaf(.newer)` | To the day before or after, without a finger |
| `.bringUp(from:)` | The paper that lies under this one comes up. `from`: how far down it showed |
| `.freshSheet` | A blank page comes from below |
| `.putAway` | The blank page drops off the foot |
| `.story(StoryPlace)`, `.storyBack { StoryPlace }` | A story is lifted out, and settles back. With the top of its first line and the size of its letters (1 for the lead) the words do not jump. `.lift(from: rect)` and `.settle(onto: { rect })` are the same with a guess. Give `undo`, and `turnBack()` turns it round |
| `.corrected(rect)` | The correction is printed over the old words, which stand in `rect` |
| `.spread(from: point)` | Night falls, or day breaks, from the switch |
| `.tear` | Thrown away. `undo` closes it again while it still tears |

With a finger: `press.leaf(.older, paper:, change:, undo:)` gives a `Leaf`, with `move(to:)` (points the finger has gone) and `release(speed:)`; ask for it again while it flies and it is caught where it is.

`press.isMoving` is true while a sheet is in the air, `press.slot` while a printed one passes into the Island: the Island follows it. The sheet is cut off 46 under the top of the screen.

The lock: `.unfold(from: the squares)`.

`press.turnBack()` turns what moves round, if it has an `undo`, and says whether it did. `press.finish()` has everything arrive at once.

**Printing**: `press.print(words, paper:) { text = "" }` where `words` is the place of what was written. It returns at once; the page can be written on in the same frame, and several can be on their way.

## On the page

| | |
|---|---|
| `Printed(ready:) { page } shape: { page of the same shape }` | While something is read: nothing for 120 ms, then blind type under a dry roller; when it is there the roller takes ink and prints |
| `DayPicture(scene:, paper:, inked:)` | The day's picture in dots. It lives while it is seen |
| `Crossword(squares:, paper:, inked:)` | The year. `inked` from 0 to 1 |
| `Loupe` | The glass over it: `.loupe(at:, name:)` on a view |
| `CatPicture(.stand, paper:)` | The pictures of the empty pages and of the two that have gone wrong, and the cat that waits |
| `LockPicture(open:, cat:, paper:)` | The stand of the lock. `open` from 0 to 1; the cat is `.asleep`, `.awake` or `.gone` |
| `PressPicture(thread:, runs:, share:, paper:)` | The press in 3D: Connect, and bringing the papers in |
| `.waits(_:)` | Ink along the foot of what was pressed, from 120 ms on |
| `.struck(_:)` | A line that is being taken away |
| `.shakes(_:)` | Its head, each time the number changes |
| `.glows(_:)` | A light around what changed, each time the number changes |
| `InkRule(off:, sent:)` | The double rule: dots without signal, ink for each thought sent |
| `RollingNumber`, `SetLine` | A number that rolls over, a line that is set letter by letter |
| `ClueAnswer(letters:, solved:, nth:)` | Letters that drop into their boxes; `nth`: which clue, so that each begins after the one before |
| `Marked(text:, spans:)` | What was found, under a marker |

## The opening

`Opening(paper:) { done }` over the page that is already there. 2.6 s; a touch ends it.

## To hear and to feel

`await Sounds.shared.prepare()` once, after the first page is there: it makes them off the main thread. Until then nothing is heard.

`Sounds.shared.play(.printed)`, `Haptics.shared.play(.thud)`. Both are switched with `isOn`. The press plays its own.

## Looked at frame by frame

In test builds (`STEPS`) `Frames.opening(at:size:paper:)`, `Frames.press(_:size:paper:)` and `Frames.sheets(_:at:old:new:paper:)` give any moment as a picture, without a screen. A test that draws every tenth of each movement finds what flickers, jumps or comes out empty.

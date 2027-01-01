// What the journeys of the demo do not show, each with the reason (spec 18). Anything else the app can
// show has to be in one of them: `tests/e2e/shown.spec.ts` fails for what is neither there nor here.

const VALUE = "The same line with another value, and it is shown with one.";
const DAY = "Which of them is shown follows from the day it is played on.";
const REPORT = "Only in the report that Connection copies: it is never on the page.";
const SERVER = "The same line with another sentence, and it is shown with one.";
const DEVICE = "What the device it is played on is called: another one has another name.";
const REAL = "Only the app itself has it, and not its demo.";

/** Texts, as they are in the source. */
export const UNSEEN: Record<string, string> = {
  "Turn your phone upright":
    "A page cannot turn the phone that it is on. upright.spec.ts turns it, during a journey too.",
  "a minute ago": VALUE,
  "… minutes ago": VALUE,
  "an hour ago": VALUE,
  "… hours ago": VALUE,
  "last … min ago": VALUE,
  "last … h ago": VALUE,
  "after a minute away": VALUE,
  "after five minutes away": VALUE,
  "after an hour away": VALUE,
  "Only this one": VALUE,
  "one other": VALUE,
  "None yet": VALUE,
  "the one day": VALUE,
  "a second": VALUE,
  "one change": VALUE,
  "One change has": VALUE,
  "Column …": VALUE,
  "The one so far took … ms.": VALUE,
  "Sign in to go on.": VALUE,
  "Last seen today":
    "Blind type under a list that is read: its shape is seen, and never its words.",
  "fd_1234…, used today": "Blind type under a list that is read, as above.",
  "Added today, not used yet": "Blind type under a list that is read, as above.",
  ", for …":
    "A passkey of another address: the demo has one. passkeys.spec.ts makes one of another.",
  "The busiest day of the week":
    "Blind type of the back page, on a device that takes long to count.",
  "The hour of the day": "Blind type of the back page, as above.",

  "Too few for a crossword.":
    "A year that is over with fewer than ten thoughts: the demo's are full. looked-again.spec.ts has one.",
  "It takes ten thoughts.": "Of such a year, as above.",
  "in …": "Of such a year, as above.",

  "All three are needed.": "Setting up with an empty field. setup.spec.ts leaves them empty.",
  "There is one of this device already.":
    "A second passkey on one device: the demo's window for it makes one each time.",

  "Your busiest day of the week": DAY,
  "The hour your head is loudest": DAY,
  "… came after … …": DAY,
  "Where most of it happens": DAY,
  "Your fullest month": DAY,
  "The sky you think best under": DAY,
  "The word you keep coming back to": DAY,
  "Where your longest thought was written": DAY,
  "Your longest quiet spell": DAY,
  "clear skies": DAY,
  "a storm": DAY,
  Nine: DAY,
  Ten: DAY,
  Eleven: DAY,
  Twelve: DAY,
  "New moon": DAY,
  "Young moon": DAY,
  "Half moon": DAY,
  "Nearly full": DAY,
  "Full moon": DAY,
  "Waning moon": DAY,
  "Old moon": DAY,

  "From the server": REPORT,
  Updated: REPORT,
  Waiting: REPORT,
  "HTTP …": REPORT,
  "What went wrong:": REPORT,

  "It could not be added. Try again, or do it later.": SERVER,
  "It could not be removed.": SERVER,
  "It could not be changed.": SERVER,
  "The token could not be stopped.": SERVER,
  "The server cannot be reached. Check the connection and try again.": SERVER,
  "Something went wrong on the server.": SERVER,
  "Your server refused ….": SERVER,

  Android: DEVICE,
  Mac: DEVICE,
  Windows: DEVICE,
  Linux: DEVICE,
  "a device": DEVICE,
  Firefox: DEVICE,
  Edge: DEVICE,
  Chrome: DEVICE,
  Safari: DEVICE,
  "A browser": DEVICE,
  "Your browser does not say": DEVICE,

  "Open the demo": REAL,
  "Bringing in": "What the demo brings in is there before it can be counted.",
  "an export of Feed": "The demo brings in files of other programs; its own look the same.",
  "old drawing": "A drawing is only missing from an export when Supabase does not have it.",
  "… could not be fetched.": "As above.",
};
/** What a computer has another way for. */
export const PHONE: Record<string, string> = {
  "In brief": "On a computer the oldest thoughts of a full day give up their words where they are.",
};
/** Movements, by what makes them, and movements a style names. */
export const ELSEWHERE: Record<string, string> = {};
/** Movements that only a phone has: there they have to be in a journey. */
export const PHONE_MOVES: Record<string, string> = {
  rises: "A computer's keyboard covers nothing, and nothing rides on it.",
  sinks: "As above.",
};

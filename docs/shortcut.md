# A thought from anywhere: the iOS Shortcut

Feed takes a thought from any program that can make a web request. On an iPhone that is the Shortcuts app: "Hey Siri, feed thought", a line of dictation, and it is in the journal without the app being opened. A Shortcut's file cannot be kept in this repository (Apple signs each one for the account that made it), so this page says how to make it. It takes about five minutes.

## 1. Make a token

In Feed, open **Settings**, then **API tokens**. Say what the new one is for ("My Shortcut") and press **Make a token**. It begins `fd_` and is shown once: copy it. **Stop it**, there, ends it at once, and the Shortcut with it. **Write from anywhere**, in Settings, has the steps below too, with your own address already in them.

## 2. Make the Shortcut

In the Shortcuts app, make a new Shortcut named **Feed thought** (its name is what you say to Siri), with these actions in order:

1. **Ask for Input**: "Text", with the prompt "What's on your mind?". With Siri this is dictation.
2. **Get Current Location** (optional: leave it out and the thought has no place).
3. **Get Contents of URL**:
   - URL: `https://feed.example.com/api/v1/thoughts` (your own address)
   - Method: `POST`
   - Headers: `Authorization` = `Bearer fd_…` (the token)
   - Request Body: `JSON`, with these fields:

     | Key      | Type   | Value                                               |
     | -------- | ------ | --------------------------------------------------- |
     | `body`   | Text   | the _Provided Input_ of step 1                      |
     | `tz`     | Text   | your time zone, e.g. `Europe/London`                |
     | `source` | Text   | `shortcut`                                          |
     | `lat`    | Number | the _Latitude_ of step 2 (only if you kept step 2)  |
     | `lng`    | Number | the _Longitude_ of step 2 (only if you kept step 2) |

That is all of it. To have it on the Action button, choose the Shortcut under Settings → Action Button on the iPhone. The thought has the moment the request arrives, and is on your other devices the next time they sync (within a quarter of a minute while the app is open).

## From a link

`https://feed.example.com/new?text=The%20ferry%20was%20late` opens Feed with those words already on the page, to be printed or gone on with. Anything that opens an address can use it.

## What the request is

```http
POST /api/v1/thoughts
Authorization: Bearer fd_…
Content-Type: application/json

{ "body": "The ferry was late, and nobody minded.", "tz": "Europe/London", "source": "shortcut", "lat": 51.50735, "lng": -0.12776 }
```

The answer is `201` with the thought. Other fields the route takes: `written_at` (an ISO moment, when the thought is not of now) and `id` (a UUID; sending the same one again changes nothing, which makes a retry safe). `lat` and `lng` come together or not at all, and are kept to five decimal places. A failure is `{ "error": { "code", "message" } }`: `401` for a token that is wrong or revoked, `400` with the reason for a thought the journal will not take (no text, a time zone it does not know).

`tz` is written into the Shortcut because Shortcuts has no action that gives the time zone's name; if you travel, the thought's day is the day it was in that zone. The whole API is described at `/api/v1/openapi.json` on your instance.

## Checked, and not

The request above is what `tests/e2e/shortcut.spec.ts` sends, with a token made in Settings as in step 1, and the thought is then seen in the app. The Shortcut itself (its actions as named here, Siri's dictation, the location permission) has not been run on an iPhone by the test suite: that is the owner's to do, and what is found belongs in `ARCHITECTURE.md` § Outside programs.

# What an iPhone app needs

The server's address and an API token, and nothing else. Everything below is under `https://<your Feed>/api/v1`; the machine-readable description is at `/api/v1/openapi.json`. Supabase is never talked to directly, so a gate in front of Feed needs to leave out only `/api` (and `/demo`, if you want it).

## 1. Connect

1. `GET /instance` needs no token. It says that this is a Feed (`"name": "Feed"`), and whether it is set up (`configured`). Anything else than JSON means that something in front of Feed covers `/api`.
2. The token is made in Settings, under _API tokens_, where it is shown once beside the address, each with a key that copies it. Send it with everything: `Authorization: Bearer fd_…`. It does not run out, and is stopped in the same place. Keep it in the Keychain.
3. `GET /settings` tells whether it is good: `200`, or `401` when it is not known or was stopped.

## 2. Fill the phone's store

`GET /sync/pull` with no `since` is the first sync: thoughts from the newest back, so that today is there from the first page. While `more` is true, ask again with `before_written_at` and `before_id` from `next`. **Keep the `seq` of the first page**: it is where keeping up begins.

## 3. Hear of changes in real time

`GET /live` stays open and answers with [server-sent events](https://html.spec.whatwg.org/multipage/server-sent-events.html):

```
event: ready
data: {"seq":1204}

event: change
data: {"seq":1207}

: beat
```

- `ready` comes at once. From then on, whatever changes is told of, usually within a third of a second.
- On `ready` and on every `change`: if its `seq` is higher than yours, `GET /sync/pull?since=<yours>` and keep the `seq` it answers, until `more` is false. An event never says what changed.
- A line that begins with `:` says only that the connection lives. It comes every 20 seconds: after 45 seconds of nothing at all, take the connection for dead.
- When it ends, connect again after 1 second, then 2, 4 and so on up to 30. `ready` tells you whether you missed something.
- If it cannot be had, pull every 2 seconds while the app is open.
- Hang up when the app goes to the background; connect when it is back.

`URLSession.bytes(for:)` reads it line by line. Give the request a `timeoutInterval` of 45 seconds: it counts from the last byte.

## 4. Write, also with no signal

Put a change in the phone's own store and in a queue, show it, and send the queue in order: `POST /sync/push` with `{ "ops": [...] }`, a hundred at most. Each has an `op_id` made on the phone, so sending one again does nothing. Each is answered for: `applied`, `replayed`, or `refused` with why. What the phone wrote itself comes back as a `change` like any other, and pulling it changes nothing.

`400` and `403` are final. Anything else, or no answer, is worth another try later.

## 5. The rest

A token reads and writes the whole journal, its places, settings, export and import. It cannot sign in or out, change the passcode, or make and stop tokens: those are done in the app.

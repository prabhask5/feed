# What Feed sends, and to whom

Feed is for one person. The journal is in your Supabase and on your own devices, and nowhere else.

- **The words of a thought never leave your server and your Supabase**, in any configuration.
- **No language model reads or writes anything.** There are no summaries, no chat with the journal and no generated text, and there is no setting that adds them.
- **No analytics, and nothing fetched from anyone else when a page is opened:** no third-party scripts, fonts or images. The pages' own security policy names no origin but the app and your Supabase.

## What can be switched on

Three things contact somebody else. Each is off until you switch it on in Settings, and Settings says there what it sends.

| Feature             | What is sent                                                                                                        | To whom                                                        |
| ------------------- | ------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| Neighbourhood names | The coordinates of a place you wrote at, rounded to about 110 m, from your server                                   | A geocoder: OpenStreetMap's Nominatim unless you set another   |
| Weather             | Coordinates rounded to about 11 km, and a date, from your server                                                    | Open-Meteo                                                     |
| A daily nudge       | An empty notification: no text at all. The words you see are in the app. With it, a contact address for your server | Your browser's notification service (Apple, Google or Mozilla) |

The town a thought is stamped with is worked out on the device itself, from a list of places that comes with the app; switching place on sends nothing to anyone.

## Meaning

Finding thoughts by what they are about is done by a small model that runs inside Feed's own container. It reads your thoughts on your server; nothing is sent anywhere, and it is not a language model: it turns a thought into a list of numbers and can do nothing else.

## On a device

A device you sign in on keeps a full copy of the journal, so that everything works with no network. After five minutes out of sight (you can change this) the app asks for the passcode again, or Face ID or Touch ID. That lock keeps the journal from eyes; it is not encryption, and what protects the copy at rest is the device's own encryption. Signing out removes the copy, and Settings lists every signed-in device and can sign any of them out.

## Other programs

A program can read and write the journal through the API only with a token you made for it in Settings, which you can revoke there. See [`api.md`](api.md).

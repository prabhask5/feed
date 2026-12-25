# What Feed sends, and to whom

Feed is for one person. The journal is in your Supabase and on your own devices, and nowhere else.

- **The words of a thought never leave your server and your Supabase**, in any configuration.
- **No language model reads or writes anything.** There are no summaries, no chat with the journal and no generated text, and there is no setting that adds them.
- **No analytics, and nothing fetched from anyone else when a page is opened:** no third-party scripts, fonts or images. The pages' own security policy names no origin but the app and your Supabase.

## What can be switched on

Two things ask somebody else. Each is off until you switch it on in Settings, which says what it sends.

| Feature                     | What is sent                                                                      | To whom                                                      |
| --------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Closer names (under Places) | The coordinates of a place you wrote at, rounded to about 110 m, from your server | A geocoder: OpenStreetMap's Nominatim unless you set another |
| Note the weather            | Coordinates rounded to about 11 km, and a date, from your server                  | Open-Meteo                                                   |

The town beside a thought is worked out on the device itself, from a list of places that comes with the app; "Say where I am" sends nothing to anyone.

## On a device

A device you sign in on keeps a full copy of the journal, so that everything works with no network. With the lock switched on in Settings, the app asks for the passcode again after some time out of sight, five minutes unless you say otherwise. The lock keeps the journal from eyes; it is not encryption, and what protects the copy at rest is the device's own encryption. Signing out removes the copy, and Devices, in Settings, lists every one that is signed in and can sign any of them out.

## Other programs

A program can read and write the journal through the API only with a token you made for it in Settings, under "Write from anywhere", where you can also stop it. See [`api.md`](api.md).

# Taking the journal out, and bringing writing in

The journal is yours and should outlive Feed. Both of these are in Settings, under "Bring in and take out", and both work from the copy on the device, so the export works with no network.

## Export

It makes one zip of plain files that read without Feed:

| File                              | What it is                                                                                                                                                                                                                                                                           |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `README.txt`                      | What is in the archive, and the version of its format                                                                                                                                                                                                                                |
| `thoughts.jsonl`                  | One thought on each line, as JSON, with every field Feed keeps: the moment, the time zone it was written in, the place by name and by coordinates, the weather, whether it leads its day, its tags; and, from before The Edition, what it answered and the card it was written under |
| `revisions.jsonl`                 | The earlier versions of thoughts that were edited                                                                                                                                                                                                                                    |
| `sketches.jsonl`                  | The strokes of each drawing, as Feed keeps them                                                                                                                                                                                                                                      |
| `sketches/<id>.svg`               | Each drawing as a picture any browser or drawing program opens                                                                                                                                                                                                                       |
| `thoughts/<year>/<yyyy-mm-dd>.md` | A page of Markdown for each day: each thought under the time on the clock where it was written, with its place                                                                                                                                                                       |

What was thrown away is not exported. The zip is not compressed, so that any tool on any system opens it; 200,000 thoughts are about 110 MB.

## Import

"Choose a file" reads it on the device, shows what it found (how many thoughts, from when to when, the first few, and anything it could not read), and brings nothing in until you say so. Bringing the same file in twice adds nothing.

| What                   | How it is read                                                                                                                                                                                                                                                                                                                                     |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A Feed export          | The `.zip`, or `thoughts.jsonl` alone. Everything comes back as it was: ids, moments, places, drawings, what led each day. Earlier versions are in the export to read and are not brought back                                                                                                                                                     |
| Markdown or plain text | A heading that is a date (`# 2019-03-14`) begins a day; a heading that is a time (`## 9:41 pm`, `## 21:41`) begins a thought at that time; each paragraph is a thought. A file with no date heading takes its day from `date:` in its front matter, from a date in its name, or from when it was last changed. Several files can be chosen at once |
| CSV                    | A column for the date and one for the text, and optionally the place, latitude and longitude. The columns are guessed from the header and can be changed in the preview                                                                                                                                                                            |
| Day One                | Its JSON export: the text, the moment, the time zone and the place of each entry                                                                                                                                                                                                                                                                   |
| Notes saved as text    | Switch on "One thought in each file": one file is one thought, on the date in its name or the date it was last changed                                                                                                                                                                                                                             |

Dates with no time zone are read as times on the device's own clock. A thought longer than 20,000 characters is said in the preview and left out.

Other programs can do both through the API: `GET /api/v1/export` and `POST /api/v1/import`. See [`api.md`](api.md).

// The journal as files, and files as a journal (spec 15): what an export holds, and what
// each kind of file an import reads becomes.
import { describe, expect, it } from "vitest";
import {
  dayPage,
  EXPORT_FORMAT,
  exportFiles,
  type ExportThought,
  sketchSvg,
} from "@feed/shared/archive/export";
import {
  csvRows,
  guessColumns,
  prepare,
  readCsv,
  readDayOne,
  readFeed,
  readMarkdown,
  readNote,
  stableId,
  summary,
} from "@feed/shared/archive/import";

const thought = (over: Partial<ExportThought>): ExportThought => ({
  id: "018f0000-0000-7000-8000-000000000001",
  body: "The harbour, grey and very still.",
  written_at: "2026-03-14T08:41:00.000Z",
  tz: "Europe/Lisbon",
  local_date: "2026-03-14",
  lat: null,
  lng: null,
  accuracy_m: null,
  place_id: null,
  place: null,
  weather: null,
  reply_to: null,
  prompt_id: null,
  prompt: null,
  prompt_builtin: false,
  sketch_id: null,
  pinned: false,
  source: "app",
  revision: 1,
  tags: [],
  created_at: "2026-03-14T08:41:00.000Z",
  updated_at: "2026-03-14T08:41:00.000Z",
  ...over,
});
const iso = (moment: number) => new Date(moment).toISOString();

describe("an export", () => {
  const thoughts = [
    thought({
      id: "018f0000-0000-7000-8000-000000000002",
      body: "Later, in Tokyo. #travel",
      written_at: "2026-03-14T23:30:00.000Z",
      tz: "Asia/Tokyo",
      local_date: "2026-03-15",
      place: "Shibuya, Tokyo",
      tags: ["travel"],
      sketch_id: "018f0000-0000-7000-8000-0000000000aa",
    }),
    thought({ prompt: "What can you hear right now?", prompt_builtin: true }),
  ];
  const files = exportFiles({
    thoughts,
    sketches: [
      { id: "018f0000-0000-7000-8000-0000000000aa", aspect: "square", data: "AAAA", svg: "<svg/>" },
    ],
    revisions: [],
    made: "2026-12-02",
  });
  const file = (name: string) => files.find((each) => each.name === name)?.text;

  it("is a note, a line of JSON for each thought, each sketch, and a page for each day", () => {
    expect(files.map((each) => each.name)).toEqual([
      "README.txt",
      "thoughts.jsonl",
      "revisions.jsonl",
      "sketches.jsonl",
      "sketches/018f0000-0000-7000-8000-0000000000aa.svg",
      "thoughts/2026/2026-03-14.md",
      "thoughts/2026/2026-03-15.md",
    ]);
    expect(file("README.txt")).toContain(`Format ${EXPORT_FORMAT}. 2 thoughts, 1 sketches.`);
    const lines = (file("thoughts.jsonl") as string)
      .trimEnd()
      .split("\n")
      .map((line) => JSON.parse(line));
    // In the order they were written, every field there.
    expect(lines.map((line) => line.body)).toEqual([
      "The harbour, grey and very still.",
      "Later, in Tokyo. #travel",
    ]);
    expect(lines[0]).toEqual({ format: EXPORT_FORMAT, ...thoughts[1] });
  });

  it("writes a day as a page: the time on the clock where it was written, the place, the card, the words", () => {
    expect(file("thoughts/2026/2026-03-14.md")).toBe(
      "# 14 March 2026\n\n## 08:41\n\n> What can you hear right now?\n\nThe harbour, grey and very still.\n",
    );
    expect(file("thoughts/2026/2026-03-15.md")).toBe(
      "# 15 March 2026\n\n## 08:30 · Shibuya, Tokyo\n\nLater, in Tokyo. #travel\n\n![a sketch](../../sketches/018f0000-0000-7000-8000-0000000000aa.svg)\n",
    );
    expect(dayPage("2026-03-14", [])).toBe("# 14 March 2026\n");
  });

  it("draws a sketch as a file any program opens, in its own inks", () => {
    expect(
      sketchSvg({
        width: 1000,
        height: 750,
        paths: [
          { d: "M0 0L5 5Z", ink: 2, opacity: 1 },
          { d: "M1 1Z", ink: 0, opacity: 0.55 },
        ],
      }),
    ).toBe(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 750" width="1000" height="750"><rect width="100%" height="100%" fill="#f3efe5"/><path d="M0 0L5 5Z" fill="#2f5f93"/><path d="M1 1Z" fill="#6a645c" opacity="0.55"/></svg>\n',
    );
  });

  it("is read back as the same thoughts and sketches", () => {
    const back = readFeed(file("thoughts.jsonl") as string, file("sketches.jsonl") as string);
    expect(back.problems).toEqual([]);
    expect(back.thoughts.map((each) => each.from)).toEqual(
      [thoughts[1], thoughts[0]].map((each) => ({ format: EXPORT_FORMAT, ...each })),
    );
    expect(back.thoughts.map((each) => [each.id, iso(each.writtenAt), each.tz])).toEqual([
      [thoughts[1]!.id, "2026-03-14T08:41:00.000Z", "Europe/Lisbon"],
      [thoughts[0]!.id, "2026-03-14T23:30:00.000Z", "Asia/Tokyo"],
    ]);
    expect(back.sketches).toEqual([
      { id: "018f0000-0000-7000-8000-0000000000aa", aspect: "square", data: "AAAA" },
    ]);
  });

  it("says which lines it could not read, and reads the rest", () => {
    const back = readFeed(`${JSON.stringify(thoughts[0])}\nnot json\n{"id":3}\n`);
    expect(back.thoughts).toHaveLength(1);
    expect(back.problems).toEqual([
      "Line 2 of thoughts.jsonl could not be read.",
      "Line 3 of thoughts.jsonl could not be read.",
    ]);
  });
});

describe("Markdown and plain text", () => {
  const read = (text: string, tz = "Europe/London") =>
    readMarkdown(text, { tz, fileDate: "2019-06-01" });

  it("takes date headings as days, time headings as times, and paragraphs as thoughts", () => {
    const { thoughts, problems } = read(
      "# 2019-03-14\n\n## 9:41 pm\n\nThe first.\nStill the first.\n\nA minute after.\n\n## 07.05\nMorning.\n\n# 2019-07-01\n\nNo time: noon.\n\nAnd a minute past.\n",
    );
    expect(problems).toEqual([]);
    expect(thoughts.map((each) => [iso(each.writtenAt), each.body])).toEqual([
      ["2019-03-14T21:41:00.000Z", "The first.\nStill the first."],
      ["2019-03-14T21:42:00.000Z", "A minute after."],
      ["2019-03-14T07:05:00.000Z", "Morning."],
      // Summer time in London: noon there is eleven in UTC.
      ["2019-07-01T11:00:00.000Z", "No time: noon."],
      ["2019-07-01T11:01:00.000Z", "And a minute past."],
    ]);
  });

  it("takes the day from front matter, or from the file", () => {
    expect(
      read('---\ntitle: A day\ndate: "2018-01-02"\n---\nOne line.').thoughts.map((each) =>
        iso(each.writtenAt),
      ),
    ).toEqual(["2018-01-02T12:00:00.000Z"]);
    expect(
      read("Just words.\r\n\r\nAnd more.").thoughts.map((each) => iso(each.writtenAt)),
    ).toEqual(["2019-06-01T11:00:00.000Z", "2019-06-01T11:01:00.000Z"]);
  });

  it("keeps a heading that is neither as words, and reads a wall time in the zone given", () => {
    expect(read("## On the train\nGoing north.").thoughts.map((each) => each.body)).toEqual([
      "On the train\nGoing north.",
    ]);
    expect(
      read("# 2019-03-14\n## 9am\nTokyo.", "Asia/Tokyo").thoughts.map((each) =>
        iso(each.writtenAt),
      ),
    ).toEqual(["2019-03-14T00:00:00.000Z"]);
  });

  it("puts nothing in time to come: noon is not over on the day the file was written", () => {
    const at = (hour: number) => Date.UTC(2019, 5, 1, hour);
    const read = (modified: number) =>
      readMarkdown("One.\n\nTwo.\n\n# 2019-05-30\nEarlier.", {
        tz: "UTC",
        fileDate: "2019-06-01",
        modified,
      }).thoughts.map((each) => iso(each.writtenAt));
    expect(read(at(9))).toEqual([
      "2019-06-01T08:59:00.000Z",
      "2019-06-01T09:00:00.000Z",
      "2019-05-30T12:00:00.000Z",
    ]);
    expect(read(at(18)).slice(0, 2)).toEqual([
      "2019-06-01T12:00:00.000Z",
      "2019-06-01T12:01:00.000Z",
    ]);
  });

  it("says so when there is no date at all", () => {
    expect(readMarkdown("Words.", { tz: "UTC", fileDate: "" }).problems).toEqual([
      '"Words." has no date.',
    ]);
  });
});

describe("CSV", () => {
  it("reads quoted fields with commas, line breaks and quotes", () => {
    expect(csvRows('a,b\r\n"one, two","say ""hi""\nthere"\n\n3,\n')).toEqual([
      ["a", "b"],
      ["one, two", 'say "hi"\nthere'],
      ["3", ""],
    ]);
  });

  it("guesses its columns from the header", () => {
    expect(guessColumns(["Date", "Entry", "Location", "Latitude", "Longitude"])).toEqual({
      date: 0,
      text: 1,
      place: 2,
      lat: 3,
      lng: 4,
    });
    expect(guessColumns(["when", "note"])).toEqual({ date: 0, text: 1 });
    expect(guessColumns(["a", "b"])).toBeUndefined();
  });

  it("makes a thought of each row, and says which rows it could not", () => {
    const { thoughts, problems } = readCsv(
      'date,text,place,lat,lng\n2020-05-01 08:30,"Coffee, then rain.",Porto,41.15,-8.61\n2020-05-02T10:00:00+09:00,With a zone.,,,\n2020-05-03,A day alone.,,,\nyesterday,No date.,,,\n2020-05-04,,,,\n',
      { tz: "Europe/Lisbon" },
    );
    expect(
      thoughts.map((each) => [iso(each.writtenAt), each.body, each.place, each.lat, each.lng]),
    ).toEqual([
      ["2020-05-01T07:30:00.000Z", "Coffee, then rain.", "Porto", 41.15, -8.61],
      ["2020-05-02T01:00:00.000Z", "With a zone.", null, null, null],
      ["2020-05-03T11:00:00.000Z", "A day alone.", null, null, null],
    ]);
    expect(problems).toEqual(["Row 5 has no date that can be read.", "Row 6 has no text."]);
    expect(readCsv("a,b\n1,2\n", { tz: "UTC" }).problems).toEqual([
      "The file needs a column for the date and a column for the text.",
    ]);
  });
});

describe("Day One and Apple Notes", () => {
  it("reads Day One's JSON: text, moment, zone and place", () => {
    const { thoughts, problems } = readDayOne(
      JSON.stringify({
        entries: [
          {
            text: "A walk\\. Then tea\\!",
            creationDate: "2021-08-09T17:20:00Z",
            timeZone: "America\\/New_York",
            location: {
              placeName: "Prospect Park",
              localityName: "Brooklyn",
              latitude: 40.66,
              longitude: -73.97,
            },
          },
          { text: "No place.", creationDate: "2021-08-10T09:00:00Z" },
          { text: "", creationDate: "2021-08-11T09:00:00Z" },
          { text: "No date." },
        ],
      }),
      { tz: "Europe/London" },
    );
    expect(
      thoughts.map((each) => [iso(each.writtenAt), each.body, each.tz, each.place, each.lat]),
    ).toEqual([
      [
        "2021-08-09T17:20:00.000Z",
        "A walk. Then tea!",
        "America/New_York",
        "Prospect Park, Brooklyn",
        40.66,
      ],
      ["2021-08-10T09:00:00.000Z", "No place.", "Europe/London", null, null],
    ]);
    expect(problems).toEqual(["Entry 3 has no text.", "Entry 4 has no date."]);
    expect(readDayOne("{", { tz: "UTC" }).problems).toEqual(["The file is not Day One's JSON."]);
  });

  it("reads a note as one thought, at the file's own moment or the day's noon", () => {
    expect(
      readNote("Shopping\n\nmilk\n", {
        tz: "UTC",
        fileDate: "2022-02-02",
        modified: Date.UTC(2022, 1, 3, 4, 5),
      }).thoughts.map((each) => [iso(each.writtenAt), each.body]),
    ).toEqual([["2022-02-03T04:05:00.000Z", "Shopping\n\nmilk"]]);
    expect(
      readNote("x", { tz: "UTC", fileDate: "2022-02-02" }).thoughts.map((each) =>
        iso(each.writtenAt),
      ),
    ).toEqual(["2022-02-02T12:00:00.000Z"]);
    expect(readNote("  ", { tz: "UTC", fileDate: "2022-02-02" }).problems).toEqual([
      "The note is empty.",
    ]);
  });
});

describe("what an import says before it brings anything in", () => {
  it("gives the same thought the same id each time, and another thought another", async () => {
    const one = { body: "Coffee, then rain.", writtenAt: 1588318200000 };
    const id = await stableId("csv", one);
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(await stableId("csv", { ...one })).toBe(id);
    expect(await stableId("csv", { ...one, body: "Coffee, then sun." })).not.toBe(id);
    expect(await stableId("csv", { ...one, writtenAt: one.writtenAt + 60_000 })).not.toBe(id);
    expect(await stableId("markdown", one)).not.toBe(id);
  });

  it("is made ready: ids, sources, a thought before its answers, and an answer to nothing answering nothing", async () => {
    const [A, B, C, GONE, HERE] = ["a", "b", "c", "gone", "here"].map(
      (name) => `00000000-0000-7000-8000-${name.padStart(12, "0")}`,
    );
    const line = (over: Partial<ExportThought>) => JSON.stringify(thought(over));
    const read = readFeed(
      [
        // An answer backdated to before what it answers, an answer to a thought the journal has, one to nothing.
        line({
          id: B,
          body: "The answer.",
          written_at: "2026-01-01T00:00:00.000Z",
          reply_to: A,
          source: "shortcut",
        }),
        line({
          id: A,
          body: "The question.",
          written_at: "2026-01-02T00:00:00.000Z",
          prompt_id: "p1",
          prompt: "Mine?",
          prompt_builtin: false,
          pinned: true,
        }),
        line({
          id: C,
          body: "To one that is here.",
          written_at: "2026-01-03T00:00:00.000Z",
          reply_to: HERE,
          source: "nonsense",
        }),
        line({
          id: "d",
          body: "To one that is gone.",
          written_at: "2026-01-04T00:00:00.000Z",
          reply_to: GONE,
          prompt_id: "p2",
          prompt: "Built in?",
          prompt_builtin: true,
        }),
      ].join("\n"),
    );
    const asked: string[][] = [];
    const ready = await prepare(read, async (ids) => {
      asked.push(ids);
      return new Set([HERE as string]);
    });
    expect(asked).toEqual([[HERE, GONE]]);
    expect(ready.thoughts.map((each) => [each.id, each.reply_to, each.source])).toEqual([
      [A, null, "app"],
      [C, HERE, "import:feed"],
      ["d", null, "app"],
      [B, A, "shortcut"],
    ]);
    expect(ready.thoughts[0]).toMatchObject({ pinned: true, prompt_id: "p1" });
    expect(ready.prompts).toEqual([{ id: "p1", text: "Mine?" }]);
    const csv = await prepare(
      readCsv("date,text\n2020-05-03,Third.\n2020-05-01,First.\n", { tz: "UTC" }),
    );
    expect(csv.thoughts.map((each) => [each.body, each.source])).toEqual([
      ["First.", "import:csv"],
      ["Third.", "import:csv"],
    ]);
    expect(csv.thoughts[0]!.id).toBe(
      await stableId("csv", { body: "First.", writtenAt: Date.UTC(2020, 4, 1, 12) }),
    );
  });

  it("counts, and says from when to when, with the first few", () => {
    const read = readCsv(
      "date,text\n2020-05-03,Third.\n2020-05-01,First.\n2020-05-02,Second.\n2020-05-02,Fourth.\n",
      { tz: "UTC" },
    );
    expect(summary(read)).toEqual({
      count: 4,
      from: "2020-05-01",
      to: "2020-05-03",
      sample: ["Third.", "First.", "Second."],
    });
    expect(summary(readCsv("date,text\n", { tz: "UTC" }))).toEqual({
      count: 0,
      from: null,
      to: null,
      sample: [],
    });
  });
});

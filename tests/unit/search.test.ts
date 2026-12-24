// Search (spec 11): the query language, and what answers a query, the plain way.
import { describe, expect, it } from "vitest";
import { type Rng, rng } from "@feed/shared/rng";
import { searchDoc } from "@feed/shared/search/doc";
import { tokens } from "@feed/shared/search/fold";
import { SearchIndex } from "@feed/shared/search/index";
import { archive, generateArchive } from "@feed/shared/seed";
import { highlights, matches, oneAway, type SearchDoc } from "@feed/shared/search/match";
import { filterOf, isEmpty, parseQuery, withFilter } from "@feed/shared/search/query";

const doc = (over: Partial<SearchDoc> = {}): SearchDoc => ({
  id: "a",
  body: "Walked the long way round to the café, thinking about rain. #walk",
  place: "Bushwick, New York",
  tags: ["walk"],
  localDate: "2027-03-14",
  hour: 3,
  writtenAt: Date.parse("2027-03-14T03:20:00Z"),
  sketch: false,
  reply: false,
  pinned: false,
  weather: "rain",
  night: true,
  ...over,
});
const found = (text: string, over?: Partial<SearchDoc>) => matches(parseQuery(text), doc(over));
const terms = (text: string) =>
  parseQuery(text).clauses.map(({ term, not }) => (not ? { not: term } : term));

describe("the query language", () => {
  it("reads words, phrases, tags, exclusions and filters", () => {
    expect(terms('rain "long way" #Walk -snow')).toEqual([
      { kind: "word", word: "rain" },
      { kind: "phrase", words: ["long", "way"] },
      { kind: "tag", tag: "walk" },
      { not: { kind: "word", word: "snow" } },
    ]);
    expect(
      terms(
        "in:2027 in:March in:sept before:2030-05 after:2029 after:2028-02-29 before:2030-05-07",
      ),
    ).toEqual([
      { kind: "year", year: 2027 },
      { kind: "month", month: 3 },
      { kind: "month", month: 9 },
      { kind: "before", date: "2030-05-01" },
      { kind: "after", date: "2029-12-31" },
      { kind: "after", date: "2028-02-29" },
      { kind: "before", date: "2030-05-07" },
    ]);
    expect(
      terms(
        'at:"New York" at:brook hour:3 hour:22-4 has:sketch has:place is:reply is:pinned is:night weather:rain',
      ),
    ).toEqual([
      { kind: "at", words: ["new", "york"] },
      { kind: "at", words: ["brook"] },
      { kind: "hour", from: 3, to: 3 },
      { kind: "hour", from: 22, to: 4 },
      { kind: "has", what: "sketch" },
      { kind: "has", what: "place" },
      { kind: "is", what: "reply" },
      { kind: "is", what: "pinned" },
      { kind: "is", what: "night" },
      { kind: "weather", weather: "rain" },
    ]);
    expect(terms('-in:2027 -#walk -"long way" -has:sketch')).toEqual([
      { not: { kind: "year", year: 2027 } },
      { not: { kind: "tag", tag: "walk" } },
      { not: { kind: "phrase", words: ["long", "way"] } },
      { not: { kind: "has", what: "sketch" } },
    ]);
  });

  it("reads what is not a filter as words, and never fails", () => {
    expect(terms("note:this in:tuesday hour:25 before:soon has:wings 9:41 café don't")).toEqual([
      { kind: "word", word: "note" },
      { kind: "word", word: "this" },
      { kind: "word", word: "in" },
      { kind: "word", word: "tuesday" },
      { kind: "word", word: "hour" },
      { kind: "word", word: "25" },
      { kind: "word", word: "before" },
      { kind: "word", word: "soon" },
      { kind: "word", word: "has" },
      { kind: "word", word: "wings" },
      { kind: "phrase", words: ["9", "41"] },
      { kind: "word", word: "cafe" },
      { kind: "phrase", words: ["don", "t"] },
    ]);
    // A quotation left open is a phrase as far as it goes; the bare word "night" is a word.
    expect(terms('"long wa')).toEqual([{ kind: "phrase", words: ["long", "wa"] }]);
    expect(terms("night")).toEqual([{ kind: "word", word: "night" }]);
    expect(terms(' - "" # -- :: ')).toEqual([]);
    expect([
      isEmpty(parseQuery("")),
      isEmpty(parseQuery("-rain")),
      isEmpty(parseQuery("rain")),
    ]).toEqual([true, true, false]);
  });
});

describe("a filter put into a query by a control", () => {
  it("is set in place of the one that was there, quoted when it has a space, and taken out again", () => {
    expect(withFilter("", "weather", "rain")).toBe("weather:rain");
    expect(withFilter("heron weather:rain #walk", "weather", "snow")).toBe(
      "heron #walk weather:snow",
    );
    expect(withFilter("heron weather:rain", "weather", undefined)).toBe("heron");
    expect(withFilter("heron", "at", "New York")).toBe('heron at:"New York"');
    expect(withFilter('at:"New York" heron hour:22-4', "at", "Home")).toBe(
      "heron hour:22-4 at:Home",
    );
    expect(withFilter("after:2029 before:2031-05", "after", "2030-01-02")).toBe(
      "before:2031-05 after:2030-01-02",
    );
    // Other words that only look like it are left alone.
    expect(withFilter("that: at:home what:ever", "at", undefined)).toBe("that: what:ever");
  });

  it("is read back as the control shows it, and means what the language says", () => {
    expect(filterOf('heron at:"New York" hour:22-4', "at")).toBe("New York");
    expect(filterOf('heron at:"New York" hour:22-4', "hour")).toBe("22-4");
    expect(filterOf("heron", "weather")).toBeUndefined();
    for (const [key, value] of [
      ["at", "The old yard"],
      ["hour", "5-11"],
      ["weather", "storm"],
      ["before", "2030-05-01"],
      ["after", "2029-12-31"],
    ] as const) {
      const query = withFilter("heron", key, value);
      expect(filterOf(query, key)).toBe(value);
      // The language takes it as one clause beside the word, not as words.
      expect(parseQuery(query).clauses).toHaveLength(2);
    }
  });
});

describe("what answers a query", () => {
  it("a word by its beginning, without its accents, in what was written or where", () => {
    expect(["walk", "WALKED", "cafe", "café", "thin", "bush", "york"].map((q) => found(q))).toEqual(
      Array(7).fill(true),
    );
    // Not from its middle; and not a longer word than was written.
    expect(["lked", "walking", "paris"].map((q) => found(q))).toEqual([false, false, false]);
  });

  it("a word of five letters or more, one letter away", () => {
    expect(oneAway("thinking", "thinkng")).toBe(true);
    expect(["thinkng", "thinkingg", "thonking", "walkd"].map((q) => found(q))).toEqual([
      true,
      true,
      true,
      true,
    ]);
    // Two letters away, or a short word, is another word.
    expect(["thnkng", "raim", "wsy"].map((q) => found(q))).toEqual([false, false, false]);
  });

  it("a phrase exactly, a tag exactly, and every filter", () => {
    expect([found('"long way round"'), found('"way long"'), found('"long wa"')]).toEqual([
      true,
      false,
      false,
    ]);
    expect([found("#walk"), found("#wal"), found("#walk", { tags: [], body: "walk" })]).toEqual([
      true,
      false,
      false,
    ]);
    expect([found("in:2027"), found("in:2026"), found("in:march"), found("in:april")]).toEqual([
      true,
      false,
      true,
      false,
    ]);
    expect([
      found("before:2027-03-14"),
      found("before:2027-03-15"),
      found("before:2027"),
      found("before:2028"),
    ]).toEqual([false, true, false, true]);
    expect([
      found("after:2027-03-14"),
      found("after:2027-03-13"),
      found("after:2027-03"),
      found("after:2027-02"),
    ]).toEqual([false, true, false, true]);
    expect([
      found('at:"new york"'),
      found("at:bush"),
      found("at:york"),
      found('at:"york new"'),
      found("at:bush", { place: null }),
    ]).toEqual([true, true, true, false, false]);
    expect([
      found("hour:3"),
      found("hour:4"),
      found("hour:22-4"),
      found("hour:4-22"),
      found("hour:0-3"),
    ]).toEqual([true, false, true, false, true]);
    expect([
      found("has:sketch"),
      found("has:sketch", { sketch: true }),
      found("has:place"),
      found("has:place", { place: null }),
    ]).toEqual([false, true, true, false]);
    expect([
      found("is:reply"),
      found("is:pinned", { pinned: true }),
      found("is:night"),
      found("is:night", { night: false }),
    ]).toEqual([false, true, true, false]);
    expect([
      found("weather:rain"),
      found("weather:snow"),
      found("weather:rain", { weather: null }),
    ]).toEqual([true, false, false]);
  });

  it("everything asked for at once, and nothing excluded", () => {
    expect(found('rain "long way" #walk in:2027 at:bush hour:0-5 is:night -snow -has:sketch')).toBe(
      true,
    );
    expect(found("rain -walked")).toBe(false);
    // What is excluded is excluded by its beginning, not by being a letter away.
    expect([found("-train"), found("train"), found("-rai")]).toEqual([true, true, false]);
    expect(found("rain snow")).toBe(false);
    expect(found("-snow")).toBe(true);
    expect(found("")).toBe(true);
  });
});

describe("what is marked", () => {
  const body = "Walked the long way round to the Café, thinking about rain. #walk";
  const marked = (text: string, of = body) =>
    highlights(parseQuery(text), of).map(([a, b]) => of.slice(a, b));
  it("the words that answered, as they were written", () => {
    expect(marked("walk")).toEqual(["Walked", "walk"]);
    expect(marked("cafe rain")).toEqual(["Café", "rain"]);
    expect(marked('"long way round"')).toEqual(["long way round"]);
    expect(marked("#walk")).toEqual(["#walk"]);
    expect(marked("thinkng")).toEqual(["thinking"]);
  });
  it("overlapping answers once, and nothing for what was excluded or only filtered", () => {
    expect(marked('"long way" way')).toEqual(["long way"]);
    expect(marked("rain -walk in:2027")).toEqual(["rain"]);
    expect(marked("naive", "A naïve façade, naïvely.")).toEqual(["naïve", "naïvely"]);
    expect(marked("in:2027")).toEqual([]);
  });
});

// ── the index ────────────────────────────────────────────────────────────────
// These read whole invented archives and ask hundreds of questions of them: they are given room.
describe("the index", { timeout: 30_000 }, () => {
  const WEATHERS = ["clear", "cloud", "rain", "snow", "storm", "fog", "wind", null, null];
  /** The small invented archive, each thought given a weather so that every filter has something to find. */
  const docs: SearchDoc[] = generateArchive(archive("small", "2026-06-30")).map((thought, i) => ({
    ...searchDoc(thought),
    weather: WEATHERS[i % WEATHERS.length] as string | null,
  }));
  const built = (list: SearchDoc[]) => {
    const index = new SearchIndex();
    for (const each of list) index.add(each);
    return index;
  };
  const newestFirst = (a: SearchDoc, b: SearchDoc) =>
    b.writtenAt - a.writtenAt || (a.id < b.id ? 1 : -1);
  /** The plain way: every thought asked, one by one. */
  const plainly = (text: string, list: SearchDoc[]) =>
    list
      .filter((each) => matches(parseQuery(text), each))
      .sort(newestFirst)
      .map((each) => each.id);
  /** A whole number from `low` to `high`, both included. */
  const between = (r: Rng, low: number, high: number) => low + r.int(Math.max(1, high - low + 1));
  const all = (index: SearchIndex, text: string) =>
    index.search(parseQuery(text), { limit: Infinity }).ids;

  /** Queries made of what the archive holds: its words whole, cut short and misspelt, its phrases, tags, places and dates. */
  function queries(r: Rng, list: SearchDoc[], count: number): string[] {
    const pick = <T>(of: readonly T[]) => of[between(r, 0, of.length - 1)] as T;
    const piece = (): string => {
      const from = pick(list);
      const words = tokens(from.body);
      const word = pick(words.length ? words : ["rain"]);
      switch (between(r, 0, 15)) {
        case 0:
          return word;
        case 1:
          return word.slice(0, between(r, 1, Math.max(1, word.length)));
        case 2: {
          // One letter dropped, added or changed.
          const at = between(r, 0, Math.max(0, word.length - 1));
          return pick([
            word.slice(0, at) + word.slice(at + 1),
            `${word.slice(0, at)}x${word.slice(at)}`,
            `${word.slice(0, at)}x${word.slice(at + 1)}`,
          ]);
        }
        case 3: {
          const at = between(r, 0, Math.max(0, words.length - 2));
          return `"${words.slice(at, at + between(r, 2, 3)).join(" ")}"`;
        }
        case 4:
          return from.tags.length ? `#${pick(from.tags)}` : "#walk";
        case 5:
          return `in:${from.localDate.slice(0, 4)}`;
        case 6:
          return `in:${pick(["jan", "february", "mar", "june", "october"])}`;
        case 7:
          return `${pick(["before", "after"])}:${pick([from.localDate, from.localDate.slice(0, 7), from.localDate.slice(0, 4)])}`;
        case 8: {
          const place = tokens(from.place ?? "kyoto");
          return place.length > 1 && between(r, 0, 1)
            ? `at:"${place.slice(0, 2).join(" ")}"`
            : `at:${pick(place).slice(0, between(r, 2, 6))}`;
        }
        case 9:
          return between(r, 0, 1)
            ? `hour:${from.hour}`
            : `hour:${between(r, 0, 23)}-${between(r, 0, 23)}`;
        case 10:
          return pick(["has:sketch", "has:place", "is:reply", "is:pinned", "is:night"]);
        case 11:
          return `weather:${pick(["clear", "cloud", "rain", "snow", "storm", "fog", "wind"])}`;
        case 12:
          return pick(tokens(from.place ?? "").concat(word));
        default:
          return word;
      }
    };
    return Array.from({ length: count }, () =>
      Array.from(
        { length: between(r, 1, 3) },
        () => (between(r, 0, 5) === 0 ? "-" : "") + piece(),
      ).join(" "),
    );
  }

  it("answers every query as asking each thought does, in the same order", () => {
    expect(docs.length).toBeGreaterThan(1000);
    const index = built(docs);
    expect(index.size).toBe(docs.length);
    const asked = queries(rng(11), docs, 400);
    let answered = 0;
    for (const text of asked) {
      const plain = plainly(text, docs);
      expect(all(index, text), text).toEqual(plain);
      const found = index.search(parseQuery(text), { limit: 20 });
      expect([found.total, found.ids], text).toEqual([plain.length, plain.slice(0, 20)]);
      if (plain.length > 0) answered++;
    }
    // The queries are not all empty-handed: most find something.
    expect(answered).toBeGreaterThan(asked.length / 2);
    // Every kind of thing that can be asked was asked.
    for (const kind of [
      '"',
      "#",
      "in:",
      "before:",
      "after:",
      "at:",
      "hour:",
      "has:",
      "is:",
      "weather:",
      "-",
    ]) {
      expect(
        asked.some((text) => text.includes(kind)),
        kind,
      ).toBe(true);
    }
  }, 30_000);

  it("counts the answers by year, and gives them oldest first or best first when asked", () => {
    const index = built(docs);
    const text = "rain";
    const plain = plainly(text, docs);
    const found = index.search(parseQuery(text), { limit: 5 });
    const years = new Map<number, number>();
    for (const id of plain) {
      const year = Number((docs.find((each) => each.id === id) as SearchDoc).localDate.slice(0, 4));
      years.set(year, (years.get(year) ?? 0) + 1);
    }
    expect(found.perYear).toEqual(years);
    expect(index.search(parseQuery(text), { order: "oldest", limit: Infinity }).ids).toEqual(
      plain.toReversed(),
    );
    // Best first: the same thoughts, those that say the word itself before those that only begin with it.
    const best = index.search(parseQuery("walk"), { order: "best", limit: Infinity }).ids;
    expect([...best].sort()).toEqual([...plainly("walk", docs)].sort());
    const says = (id: string) =>
      tokens((docs.find((each) => each.id === id) as SearchDoc).body).filter((t) => t === "walk")
        .length;
    expect(says(best[0] as string)).toBeGreaterThanOrEqual(says(best.at(-1) as string));
  });

  it("after any run of writes, edits and removals it is the index that would be built from scratch", () => {
    const r = rng(23);
    const index = new SearchIndex();
    const now = new Map<string, SearchDoc>();
    const pool = docs.slice(0, 600);
    for (let step = 0; step < 2500; step++) {
      const each = pool[between(r, 0, pool.length - 1)] as SearchDoc;
      const roll = between(r, 0, 9);
      if (roll < 5) {
        index.add(each);
        now.set(each.id, each);
      } else if (roll < 8) {
        // An edit: other words, another place, pinned or not.
        const other = pool[between(r, 0, pool.length - 1)] as SearchDoc;
        const edited = {
          ...each,
          body: other.body,
          tags: other.tags,
          place: other.place,
          pinned: !each.pinned,
        };
        index.add(edited);
        now.set(each.id, edited);
      } else {
        index.remove(each.id);
        now.delete(each.id);
      }
    }
    const list = [...now.values()];
    const scratch = built(list);
    expect(index.size).toBe(list.length);
    expect(index.waste).toBeGreaterThan(0.3);
    for (const text of queries(rng(31), list, 150)) {
      expect(all(index, text), text).toEqual(all(scratch, text));
      expect(all(index, text), text).toEqual(plainly(text, list));
    }
  });

  it("is written down in chunks, only those that changed, and read back without reading a thought again", () => {
    const index = new SearchIndex();
    // Enough thoughts for three chunks: the ten-year archive.
    const docs = generateArchive(archive("demo", "2026-06-30")).slice(0, 4600).map(searchDoc);
    for (const each of docs.slice(0, 4500)) index.add(each);
    const first = index.chunks();
    expect([...first.chunks.keys()]).toEqual([0, 1, 2]);
    expect(first.from).toBe(0);
    const kept = { words: [...first.words], chunks: [...first.chunks.values()] };
    // Nothing changed: nothing to write.
    expect(index.chunks()).toMatchObject({ words: [], chunks: new Map() });
    // One thought more, and one of the first edited: the last chunk and the first, and only the new words.
    const edited = { ...(docs[3] as SearchDoc), body: "A zyzzyva on the windowsill." };
    index.add(docs[4500] as SearchDoc);
    index.add(edited);
    const next = index.chunks();
    expect([...next.chunks.keys()].sort()).toEqual([0, 2]);
    expect(next.from).toBe(kept.words.length);
    expect(next.words).toContain("zyzzyva");
    kept.words.push(...next.words);
    for (const [n, chunk] of next.chunks) kept.chunks[n] = chunk;

    // Through JSON, as a database would keep it.
    const back = SearchIndex.from(
      JSON.parse(JSON.stringify(kept.words)),
      JSON.parse(JSON.stringify(kept.chunks)),
    );
    const list = [...docs.slice(0, 3), edited, ...docs.slice(4, 4501)];
    expect(back.size).toBe(list.length);
    for (const text of [...queries(rng(41), list, 120), "zyzzyva", "windowsil"]) {
      expect(all(back, text), text).toEqual(plainly(text, list));
    }
    // And it goes on from there.
    back.remove(edited.id);
    expect(all(back, "zyzzyva")).toEqual([]);
    // (The edited thought had been written again at the end: that is the chunk that changed.)
    expect([...back.chunks().chunks.keys()]).toEqual([2]);
  });

  it("counts the answers by hour, by weekday and by month, and knows the first and the last", () => {
    const index = built(docs);
    for (const text of ["rain", "#walk", "", "at:kyoto -rain"]) {
      const answering = docs.filter((each) => matches(parseQuery(text), each));
      const when = index.when(parseQuery(text));
      expect(when.total, text).toBe(answering.length);
      expect(when.hours, text).toEqual(
        Array.from(
          { length: 24 },
          (_, hour) => answering.filter((each) => each.hour === hour).length,
        ),
      );
      expect(when.weekdays, text).toEqual(
        Array.from(
          { length: 7 },
          (_, day) =>
            answering.filter(
              (each) => (new Date(`${each.localDate}T00:00:00Z`).getUTCDay() + 6) % 7 === day,
            ).length,
        ),
      );
      const months = new Map<string, number>();
      for (const each of answering)
        months.set(each.localDate.slice(0, 7), (months.get(each.localDate.slice(0, 7)) ?? 0) + 1);
      expect(new Map([...when.months].sort()), text).toEqual(new Map([...months].sort()));
      const byTime = [...answering].sort((a, b) => a.writtenAt - b.writtenAt);
      expect([when.first, when.last], text).toEqual([
        byTime[0]?.id ?? null,
        byTime.at(-1)?.id ?? null,
      ]);
    }
    expect(index.when(parseQuery("zebra"))).toMatchObject({ total: 0, first: null, last: null });
  });

  it("answers the same whatever order the thoughts were added and changed in", () => {
    const index = built(docs);
    const other = built([...docs].reverse());
    for (const each of docs.filter((_, i) => i % 7 === 0)) other.add(each);
    for (const text of ["", "rain", "hour:22-4"]) {
      const [a, b] = [index, other].map((each) => each.when(parseQuery(text)));
      expect({ ...b, months: [...b!.months] }, text).toEqual({ ...a, months: [...a!.months] });
      for (const order of ["newest", "oldest", "best"] as const)
        expect(other.search(parseQuery(text), { order }).ids).toEqual(
          index.search(parseQuery(text), { order }).ids,
        );
    }
    expect(other.contents()).toEqual(index.contents());
  });

  it("makes the back-of-the-book index: every tag and place by the alphabet, with its days", () => {
    const contents = built(docs).contents(4);
    const tags = [...new Set(docs.flatMap((each) => each.tags))].sort((a, b) =>
      a.localeCompare(b, "en"),
    );
    expect(contents.tags.map((line) => line.name)).toEqual(tags);
    for (const line of contents.tags) {
      const days = [
        ...new Set(
          docs.filter((each) => each.tags.includes(line.name)).map((each) => each.localDate),
        ),
      ].sort();
      expect(line.count).toBe(docs.filter((each) => each.tags.includes(line.name)).length);
      // The first three days and the last, and how many are between.
      expect(line.days).toEqual(days.length > 4 ? [...days.slice(0, 3), days.at(-1)] : days);
      expect(line.more).toBe(Math.max(0, days.length - 4));
    }
    const places = [...new Set(docs.flatMap((each) => (each.place ? [each.place] : [])))].sort(
      (a, b) => a.localeCompare(b, "en"),
    );
    expect(contents.places.map((line) => line.name)).toEqual(places);
    expect(contents.places.reduce((sum, line) => sum + line.count, 0)).toBe(
      docs.filter((each) => each.place).length,
    );
  });
});

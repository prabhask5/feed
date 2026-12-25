// The live check (spec 19): a Feed that is running, looked at from outside, with an API token.
//
//   FEED_URL=https://feed.example.com FEED_TOKEN=fd_… node scripts/live-check.mjs
//
// It is run against somebody's real journal, so its rules are strict:
//  - it writes a few thoughts of its own, on a day of 1901 that has none, and works on those alone;
//  - it asks for nothing that would hold another thought: no list, no export, no first sync;
//  - it prints what it checked, and never a word that came back;
//  - what it wrote is deleted for good at the end, also when something went wrong, and what a run
//    that was cut off left behind is deleted by the next one.
import { randomUUID } from "node:crypto";

const at = (process.env.FEED_URL ?? "").trim().replace(/\/+$/, "");
const token = (process.env.FEED_TOKEN ?? "").trim();
if (!/^https?:\/\//.test(at)) {
  console.error("FEED_URL is not set. It is the address of the Feed to look at.");
  process.exit(2);
}
/** What every thought of the check has in it, and no other. */
const MARK = "feedlivecheckqzx";
const word = MARK + randomUUID().replaceAll("-", "").slice(0, 10);

let wrong = 0;
const say = (ok, what) => {
  if (!ok) wrong++;
  console.info(`  ${ok ? "✓" : "✗"} ${what}`);
  return ok;
};
const step = (name) => console.info(`\n${name}`);

/** Asks, and gives the status and the answer. What cannot be reached has the status 0. */
async function ask(method, path, { body, as = token, manual } = {}) {
  try {
    const response = await fetch(at + path, {
      method,
      redirect: manual ? "manual" : "follow",
      headers: {
        "User-Agent": "feed-live-check",
        ...(as ? { Authorization: `Bearer ${as}` } : {}),
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(60_000),
    });
    const text = await response.text();
    let data = null;
    try {
      data = JSON.parse(text);
    } catch {
      // A page, or something in front of Feed that answers in its place.
    }
    return { status: response.status, data, text, headers: response.headers };
  } catch {
    return { status: 0, data: null, text: "", headers: new Headers() };
  }
}
const v1 = (method, path, more) => ask(method, `/api/v1${path}`, more);
const find = (q) => v1("GET", `/search?q=${encodeURIComponent(q)}`);

/** Deletes for good the thoughts with these ids, which are the check's own. */
async function remove(ids) {
  for (const id of ids) {
    await v1("DELETE", `/thoughts/${id}`);
    await v1("DELETE", `/thoughts/${id}?for_good=true`);
  }
}

step("What is open to anybody");
const health = await v1("GET", "/health", { as: "" });
if (!say(health.data?.status === "ok", `it is well (HTTP ${health.status})`)) {
  if (!health.data)
    console.info(
      "    What answered is not Feed's API. Something in front of it may be refusing this machine.",
    );
  if (health.status === 0 || !health.data) process.exit(1);
}
const instance = await v1("GET", "/instance", { as: "" });
say(instance.data?.configured === true, "it is set up");
const described = await v1("GET", "/openapi.json", { as: "" });
say(Object.keys(described.data?.paths ?? {}).length > 30, "it describes its API");

step("Demo mode, and the files every page is made of");
const demo = await ask("GET", "/demo", { as: "" });
const isDemo = demo.status === 200 && demo.text.includes("data-view=");
say(isDemo, "the demo opens");
if (isDemo) {
  const files = [
    ...new Set(
      [...demo.text.matchAll(/(?:src|href)="(\/[^"]+\.(?:js|css|woff2))"/g)].map((m) => m[1]),
    ),
    "/demo/sw.js",
    "/demo/feed.webmanifest",
    "/demo/demo.webmanifest",
    "/demo/workers/demo.js",
    "/demo/geo/places.bin",
  ];
  const answers = await Promise.all(
    files.map((file) => ask("GET", file, { as: "", manual: true })),
  );
  say(
    files.every((file) => file.startsWith("/demo/")),
    "it needs nothing outside /demo",
  );
  say(
    answers.every((each) => each.status === 200),
    `all of its ${files.length} files are there`,
  );
}

step("What is shut");
for (const path of ["/thoughts", "/search?q=a", "/sync/pull", "/settings", "/export", "/devices"]) {
  const { status } = await v1("GET", path, { as: "" });
  say(status === 401, `${path.split("?")[0]} without a token (HTTP ${status})`);
}
say(
  (await v1("GET", "/settings", { as: "fd_not-a-token" })).status === 401,
  "a token that is not one",
);
const front = await ask("GET", "/", { as: "", manual: true });
say(
  front.status >= 300 && front.status < 400,
  `the app itself asks who it is (HTTP ${front.status})`,
);

if (!token) {
  console.info("\nFEED_TOKEN is not set: what needs one was left out.");
  process.exit(wrong ? 1 : 0);
}

/** Listens to `/live`. Gives a way to wait for the next word of it, and one to hang up. */
async function listen() {
  const hangUp = new AbortController();
  const answer = await fetch(`${at}/api/v1/live`, {
    headers: { Authorization: `Bearer ${token}`, "User-Agent": "feed-live-check" },
    signal: hangUp.signal,
  }).catch(() => null);
  const heard = [];
  let wake = () => {};
  if (answer?.ok)
    void (async () => {
      let text = "";
      for await (const piece of answer.body.pipeThrough(new TextDecoderStream())) {
        text += piece;
        for (let end; (end = text.indexOf("\n\n")) >= 0; text = text.slice(end + 2)) {
          const [, name, data] = /^event: (\w+)\ndata: (.+)$/.exec(text.slice(0, end)) ?? [];
          if (name) heard.push({ name, ...JSON.parse(data) });
          wake();
        }
      }
    })().catch(() => {});
  return {
    status: answer?.status ?? 0,
    hangUp: () => hangUp.abort(),
    /** Waits for a word that comes to this, and gives it. */
    async next(is, ms = 10_000) {
      const until = Date.now() + ms;
      for (;;) {
        const found = heard.find(is);
        if (found || Date.now() > until) return found;
        await new Promise((done) => {
          wake = done;
          setTimeout(done, Math.max(1, until - Date.now()));
        });
      }
    },
  };
}

const mine = [];
try {
  step("A token");
  if (!say((await v1("GET", "/settings")).status === 200, "is taken")) throw new Error("no token");
  // What an earlier run could not take away with it. Search finds near misses too, which may be
  // somebody's own words: only what has the mark itself, letter for letter, on a day of the check's.
  const left = await find(MARK);
  const old = (left.data?.thoughts ?? [])
    .filter((each) => each.body?.includes(MARK) && each.written_at?.startsWith("1901-02-"))
    .map((each) => each.id);
  if (old.length > 0) await remove(old);

  step("Writing, on a day that has nothing");
  let day;
  for (let n = 1; n <= 28 && !day; n++) {
    const tried = `1901-02-${String(n).padStart(2, "0")}`;
    const paper = await v1("GET", `/papers/${tried}`);
    if (paper.status === 404 || paper.data?.thoughts === 0) day = tried;
  }
  if (!say(day !== undefined, "there is one")) throw new Error("no day");
  const thought = (hour, body) => {
    const id = randomUUID();
    mine.push(id);
    return { id, body, written_at: `${day}T${hour}:00:00Z`, tz: "UTC" };
  };
  const first = thought("09", `The first of them, ${word}.`);
  const second = thought("21", `A second, later that day, ${word}.`);
  say((await v1("POST", "/thoughts", { body: first })).status === 201, "one is written");
  await v1("POST", "/thoughts", { body: first });
  await v1("POST", "/thoughts", { body: second });
  say((await find(word)).data?.total === 2, "sent twice, it is there once");
  const corrected = await v1("PATCH", `/thoughts/${first.id}`, {
    body: { body: `The first, corrected, ${word}.` },
  });
  const versions = await v1("GET", `/thoughts/${first.id}/revisions`);
  say(
    corrected.status === 200 && JSON.stringify(versions.data).includes(first.body),
    "it is corrected, and its first version is kept",
  );

  step("Its paper");
  const paper = await v1("GET", `/papers/${day}`);
  say(
    paper.data?.thoughts === 2 && paper.data.lead?.thought?.id === second.id,
    "the newest leads it",
  );
  await v1("PATCH", `/thoughts/${first.id}`, { body: { pinned: true } });
  const chosen = await v1("GET", `/papers/${day}`);
  say(chosen.data?.lead?.thought?.id === first.id, "or the one that was chosen");
  const year = await v1("GET", `/back-page/1901?today=1901-12-31`);
  say(
    year.status === 200 && year.data?.squares?.length === 365,
    "and it is on the year's back page",
  );

  step("Finding");
  for (const [q, total] of [
    [`"later that day" ${word}`, 1],
    [`${word} -corrected`, 1],
    [`${word} is:pinned`, 1],
    [`${word} hour:21`, 1],
    [`${word} before:1902`, 2],
  ])
    say((await find(q)).data?.total === total, q.replaceAll(word, "…"));

  step("Keeping in step");
  const offline = thought("08", `Written with no signal, ${word}.`);
  const ops = [{ op_id: randomUUID(), kind: "thought.create", thought: offline }];
  const sent = await v1("POST", "/sync/push", { body: { ops } });
  const again = await v1("POST", "/sync/push", { body: { ops } });
  say(
    sent.data?.results?.[0]?.status === "applied" &&
      again.data?.results?.[0]?.status === "replayed",
    "what is sent twice is done once",
  );

  step("In real time");
  const live = await listen();
  const ready = await live.next((each) => each.name === "ready");
  if (say(live.status === 200 && ready !== undefined, "a client can listen")) {
    const from = performance.now();
    const told = live.next((each) => each.name === "change" && each.seq > ready.seq);
    await v1("POST", "/thoughts", { body: thought("10", `Heard of elsewhere, ${word}.`) });
    const [change, ms] = [await told, Math.round(performance.now() - from)];
    say(change !== undefined, `it hears of what is written, ${ms} ms after it was sent`);
  }
  live.hangUp();

  step("Bringing in");
  const row = {
    id: offline.id,
    written_at: offline.written_at,
    tz: "UTC",
    body: offline.body,
  };
  const brought = await v1("POST", "/import", {
    body: { format: "feed", text: JSON.stringify(row), tz: "UTC" },
  });
  say(
    brought.data?.added === 0 && brought.data?.already === 1,
    "what is there already adds nothing",
  );

  step("Throwing away");
  await v1("DELETE", `/thoughts/${first.id}`);
  say((await find(word)).data?.total === 3, "it is off its page");
  await v1("POST", `/thoughts/${first.id}/restore`);
  say((await find(word)).data?.total === 4, "and is had back");
} catch (error) {
  say(false, `it went no further: ${error instanceof Error ? error.message : "unknown"}`);
} finally {
  if (mine.length > 0) {
    step("It leaves nothing behind");
    await remove(mine);
    const gone = await Promise.all(mine.map((id) => v1("GET", `/thoughts/${id}`)));
    say(
      gone.every((each) => each.status === 404) && (await find(word)).data?.total === 0,
      "what it wrote is deleted for good",
    );
  }
}
console.info(wrong ? `\n${wrong} of them are not right.` : "\nAll of it works.");
process.exit(wrong ? 1 : 0);

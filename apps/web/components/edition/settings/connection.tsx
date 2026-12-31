"use client";

// The connection to the owner's Supabase (spec 24), as a wire room: the wire itself, with ink running
// along it for every request; how things are; how long answers take; what is on this device; the tape
// of requests; and what the server says of its side. It is looked at once a second, and only read.
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Asked, WireState } from "@feed/local";
import { feedIn, feedOut, grow, pulse, roll, shake, stamp, typeset, wait } from "@feed/press";
import type { Connection as Told, ConnectionTest, MigrateResponse } from "@feed/shared/api";
import { journal } from "@/lib/client/journal";
import { asOwner } from "@/lib/client/owner";
import { watchWire } from "@/lib/client/wire";
import { settle } from "@/lib/edition/settle";
import { waits } from "@/lib/edition/waits";
import { VERSION } from "@/lib/version";
import { Key, Rule } from "../parts";
import { readDevices } from "./devices";

/** Columns that stand side by side. */
const COLUMNS = 40;
/** A column is as tall as the root of its time: a slow answer does not flatten the others. */
const heightOf = (ms: number) => Math.max(6, Math.min(100, Math.sqrt(ms / 2500) * 100));

const count = (n: number) => n.toLocaleString("en");
const size = (bytes: number): string =>
  bytes < 1000
    ? `${bytes} B`
    : bytes < 1e6
      ? `${(bytes / 1e3).toFixed(bytes < 1e4 ? 1 : 0)} KB`
      : `${(bytes / 1e6).toFixed(bytes < 1e7 ? 1 : 0)} MB`;
function ago(at: number): string {
  if (!at) return "none yet";
  const s = Math.max(0, Math.round((Date.now() - at) / 1000));
  if (s < 5) return "last just now";
  if (s < 60) return `last ${Math.floor(s / 5) * 5} s ago`;
  if (s < 3600) return `last ${Math.floor(s / 60)} min ago`;
  return `last ${Math.floor(s / 3600)} h ago`;
}
/** What was asked for, without the part of the address that is always the same. */
const nameOf = (path: string) => path.replace(/^\/(rest\/v1\/(rpc\/)?|api\/v1\/)/, "");
const went = (asked: Asked) => asked.status > 0 && asked.status < 400;

/** Words that are set anew, letter by letter, when they are others. */
function Line({ children }: { children: string }) {
  const line = useRef<HTMLSpanElement>(null);
  const [first] = useState(children);
  useEffect(() => {
    if (line.current) void typeset(line.current, children);
  }, [children]);
  return <span ref={line}>{first}</span>;
}
/** A number that rolls over to the next. */
function Rolls({ children }: { children: string }) {
  const wheel = useRef<HTMLSpanElement>(null);
  const [first] = useState(children);
  useEffect(() => {
    if (wheel.current) void roll(wheel.current, children);
  }, [children]);
  return (
    <span className="rolls" ref={wheel}>
      {first}
    </span>
  );
}

function Dial({
  name,
  says,
  well,
  children,
}: {
  name: string;
  says: string;
  /** Left out: there is nothing to say of it yet. */
  well?: boolean;
  children: string;
}) {
  return (
    <div data-well={well}>
      <dt>{name}</dt>
      <dd>
        <b>
          <Line>{says}</Line>
        </b>
        {/* (It changes by itself: another text is another piece of paper, and nothing moves.) */}
        <small key={children}>{children}</small>
      </dd>
    </div>
  );
}
const Fact = ({ name, children }: { name: string; children: ReactNode }) => (
  <div>
    <dt>{name}</dt>
    <dd>{children}</dd>
  </div>
);

interface Kept {
  thoughts: number;
  places: number;
  thrown: number;
  waiting: number;
  refused: number;
  /** Bytes, where the browser says how many. */
  space?: number;
}
async function look(): Promise<Kept> {
  const store = await journal();
  const [thoughts, places, trash, status, room] = await Promise.all([
    store.liveCount(),
    store.places(),
    store.trash(),
    store.status(),
    navigator.storage?.estimate?.().catch(() => undefined),
  ]);
  return {
    thoughts,
    places: places.length,
    thrown: trash.length,
    waiting: status.unsent,
    refused: status.refused,
    space: room?.usage,
  };
}

interface Known {
  online: boolean;
  answers: boolean;
  wire?: WireState;
  kept?: Kept;
  told?: Told | "away";
}
/** The whole state in one sentence: that all is well, or the first thing that is not. */
function stateOf({ online, answers, wire, kept, told }: Known): string {
  const known = told === "away" ? undefined : told;
  if (!online) return "No signal. What you write is kept here, and sent when there is.";
  if (told === "away") return "Your server does not answer.";
  if (!answers || known?.reachable === false) return "Your Supabase does not answer.";
  if (known?.reset_passcode_set) return "RESET_PASSCODE is still set on your server.";
  if (known && known.schema_version !== known.latest_version)
    return "The tables are older than this Feed. Update them below.";
  if (kept && kept.refused > 0)
    return `Your server refused ${kept.refused === 1 ? "one change" : `${count(kept.refused)} changes`}.`;
  if (wire && !wire.live.on) return "Live updates are not heard. Feed asks by itself instead.";
  return wire && kept && known ? "All is well." : "Having a look.";
}
/** The same for whoever is asked for help: everything on this page, and no key, no thought, no place. */
function reportOf({
  state,
  wire,
  kept,
  told,
  devices,
  usual,
}: Omit<Known, "online" | "answers"> & {
  state: string;
  devices?: number;
  usual?: number;
}): string {
  const known = told === "away" ? undefined : told;
  const lines: [string, unknown][] = [
    ["Feed", VERSION],
    ["When", new Date().toISOString()],
    ["Device", navigator.userAgent],
    ["Database", usual === undefined ? "nothing asked yet" : `in ${usual} ms, usually`],
    [
      "From the server",
      known ? (known.reachable ? `in ${known.answered_ms} ms` : "no answer") : "?",
    ],
    ["Tables", known ? `version ${known.schema_version} of ${known.latest_version}` : "?"],
    ["Updated", known?.updates ?? "?"],
    ["Live updates", wire && (wire.live.on ? `on, ${wire.live.changes} heard` : "off")],
    ["Requests", wire && `${wire.requests}, ${wire.failed} failed`],
    ["Thoughts", kept?.thoughts],
    ["Waiting", kept?.waiting],
    ["Refused", kept?.refused],
    ["Devices", devices],
  ];
  const wrongs = (wire?.errors ?? []).map(
    (each) =>
      `${new Date(each.at).toISOString()} ${nameOf(each.path)}: ${each.why || `HTTP ${each.status}`}`,
  );
  return [
    state,
    ...lines.map(([name, value]) => `${name}: ${String(value ?? "?")}`),
    ...(wrongs.length > 0 ? ["What went wrong:", ...wrongs] : []),
  ].join("\n");
}

const CHECKS = [
  ["url", "It is reached"],
  ["auth", "It takes the publishable key"],
  ["rest", "Its database answers"],
  ["service", "It takes the secret key"],
  ["live", "It tells of changes"],
] as const;

export function Connection() {
  const [wire, setWire] = useState<WireState>();
  const [kept, setKept] = useState<Kept>();
  const [online, setOnline] = useState(true);
  const [devices, setDevices] = useState<number>();
  const rule = useRef<HTMLDivElement>(null);
  const passed = useRef(0);
  // A page that is left stays where it is, out of sight: it is alive only while it is looked at.
  const [seen, setSeen] = useState(false);
  const [visit, setVisit] = useState(0);
  useEffect(() => {
    const sheet = rule.current?.closest(".view");
    if (!sheet) return;
    let was = false;
    const eye = new IntersectionObserver((entries) => {
      const is = entries.at(-1)?.isIntersecting === true;
      if (is === was) return;
      was = is;
      setSeen(is);
      if (!is) return setVisit((nth) => nth + 1);
      // It begins at its head each time. (This is said before what it shows is painted.)
      const scroll = sheet.querySelector("[data-scroll]");
      if (scroll) scroll.scrollTop = 0;
    });
    eye.observe(sheet);
    return () => eye.disconnect();
  }, []);

  useEffect(() => {
    if (!seen) return;
    const there = () => setOnline(navigator.onLine);
    there();
    const names = ["online", "offline"];
    for (const name of names) addEventListener(name, there);
    void readDevices().then((found) => setDevices(found?.length));
    let wanted = true;
    const read = () => void look().then((found) => wanted && setKept(found));
    read();
    const stops = [
      watchWire((now) => {
        // What has gone over the wire since it was last looked at runs along it.
        const many = passed.current ? now.requests - passed.current : 0;
        passed.current = now.requests;
        if (many > 0 && rule.current) void pulse(rule.current, Math.min(many, 3));
        setWire(now);
      }),
    ];
    void journal().then((store) => wanted && stops.push(store.onChange(read)));
    return () => {
      wanted = false;
      for (const name of names) removeEventListener(name, there);
      for (const stop of stops) stop();
    };
  }, [seen]);

  const recent = wire?.recent ?? [];
  const last = recent.at(-1);
  const times = recent
    .filter(went)
    .map((each) => each.ms)
    .sort((a, b) => a - b);
  const usual = times[Math.floor(times.length / 2)];
  const answers = online && (!last || last.status > 0);
  const [told, setTold] = useState<Told | "away">();
  const state = stateOf({ online, answers, wire, kept, told });
  const report = () => reportOf({ state, wire, kept, told, devices, usual });

  return (
    <>
      <p className="say state" key={state}>
        {state} This is what goes between this device and your Supabase.
      </p>
      <div className="wire" data-away={answers ? undefined : ""}>
        <p>
          <span>This device</span>
          <span>Your Supabase</span>
        </p>
        <Rule ref={rule} />
      </div>
      <dl className="dials">
        <Dial
          name="Database"
          says={!wire ? "…" : !online ? "No signal" : answers ? "Answers" : "No answer"}
          well={wire && answers}
        >
          {usual === undefined ? "nothing asked yet" : `in ${count(usual)} ms, usually`}
        </Dial>
        <Dial
          name="Live updates"
          says={!wire ? "…" : wire.live.on ? "Listening" : "Not heard"}
          well={wire && wire.live.on}
        >
          {wire ? `${count(wire.live.changes)} heard, ${ago(wire.live.last)}` : "…"}
        </Dial>
        <Dial
          name="To send"
          says={!kept ? "…" : kept.waiting === 0 ? "Nothing" : `${count(kept.waiting)} waiting`}
          well={kept && kept.waiting === 0}
        >
          {wire ? `${count(wire.ops.sent)} sent, ${ago(wire.ops.last)}` : "…"}
        </Dial>
        <Dial
          name="Devices"
          says={
            devices === undefined
              ? online
                ? "…"
                : "Not known"
              : devices === 1
                ? "Only this"
                : `${count(devices)} in all`
          }
          well={devices !== undefined ? true : undefined}
        >
          signed in to it
        </Dial>
      </dl>

      <h3>How long it takes</h3>
      <Times recent={recent} />
      <p className="note" key={times.length ? `${times[0]} ${usual} ${times.at(-1)}` : ""}>
        {times.length === 0
          ? "A column for each answer, as it comes."
          : times.length === 1
            ? `The one so far took ${count(times[0] as number)} ms.`
            : `From ${count(times[0] as number)} to ${count(times.at(-1) as number)} ms, the last ${count(times.length)}.`}
      </p>
      <dl className="tally">
        {(
          [
            ["Requests", count(wire?.requests ?? 0)],
            ["Failed", count(wire?.failed ?? 0)],
            ["Sent", size(wire?.sent ?? 0)],
            ["Received", size(wire?.received ?? 0)],
          ] as const
        ).map(([name, value]) => (
          <div key={name} data-wrong={name === "Failed" && value !== "0" ? "" : undefined}>
            <dt>{name}</dt>
            <dd>
              <Rolls>{value}</Rolls>
            </dd>
          </div>
        ))}
      </dl>

      <h3>The tape</h3>
      <Tape recent={recent} />

      <h3>On this device</h3>
      <dl className="facts">
        <Fact name="Thoughts">{kept ? count(kept.thoughts) : "…"}</Fact>
        <Fact name="Places">{kept ? count(kept.places) : "…"}</Fact>
        <Fact name="Thrown away">{kept ? count(kept.thrown) : "…"}</Fact>
        <Fact name="Refused by your server">{kept ? count(kept.refused) : "…"}</Fact>
        <Fact name="Room it takes">
          {!kept ? "…" : kept.space === undefined ? "Your browser does not say" : size(kept.space)}
        </Fact>
      </dl>

      <ServerSide key={visit} seen={seen} told={told} onTold={setTold} report={report} />

      {wire && wire.errors.length > 0 && (
        <>
          <h3>What went wrong</h3>
          <ul className="list wrongs">
            {[...wire.errors].reverse().map((each) => (
              <li key={each.n}>
                <span>
                  {nameOf(each.path)}
                  <small>
                    {clockOf(each.at)}, {each.why || `HTTP ${each.status}`}
                  </small>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

const clockOf = (at: number) => new Date(at).toLocaleTimeString("en-GB");

/** How many of a list have come since it was last drawn, and what to do about them. */
function useFresh<T extends HTMLElement>(
  recent: readonly Asked[],
  come: (at: T, many: number) => unknown,
) {
  const at = useRef<T>(null);
  const newest = recent.at(-1)?.n ?? 0;
  const was = useRef(0);
  const moved = useRef(come);
  moved.current = come;
  useLayoutEffect(() => {
    const many = Math.min(newest - was.current, recent.length);
    const first = was.current === 0;
    was.current = newest;
    if (at.current && many > 0) void moved.current(at.current, first ? Infinity : many);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newest]);
  return at;
}

function Times({ recent }: { recent: readonly Asked[] }) {
  const columns = useFresh<HTMLDivElement>(recent, (at, many) =>
    many === Infinity
      ? Promise.all([...at.children].map((column, i) => grow(column, i * 12)))
      : feedIn(at, many),
  );
  return (
    <div
      className="times"
      role="img"
      aria-label={`How long the last ${recent.length} requests took`}
      ref={columns}
    >
      {recent.slice(-COLUMNS).map((each) => (
        <i
          key={each.n}
          data-wrong={went(each) ? undefined : ""}
          style={{ height: `${went(each) ? heightOf(each.ms) : 100}%` }}
        />
      ))}
    </div>
  );
}

function Tape({ recent }: { recent: readonly Asked[] }) {
  const tape = useFresh<HTMLOListElement>(recent, (at, many) =>
    feedOut(at, many === Infinity ? at.children.length : many),
  );
  return (
    <div className="tape" tabIndex={0} role="region" aria-label="The last requests">
      <ol ref={tape}>
        {[...recent].reverse().map((each) => (
          <li key={each.n} data-wrong={went(each) ? undefined : ""}>
            <span>
              <time>{clockOf(each.at)}</time>
              <em>{each.method}</em>
              <b>{nameOf(each.path)}</b>
              <i>{each.status || "none"}</i>
              <i>{count(each.ms)} ms</i>
            </span>
          </li>
        ))}
      </ol>
      {recent.length === 0 && <p>Nothing has gone over the wire yet.</p>}
    </div>
  );
}

/** What the server says of its own way to the database, and the two things that can be done. */
function ServerSide({
  seen,
  told,
  onTold: setTold,
  report,
}: {
  seen: boolean;
  told: Told | "away" | undefined;
  onTold: (told: Told | "away") => void;
  report: () => string;
}) {
  const [clock, setClock] = useState<string>();
  const [busy, setBusy] = useState<"test" | "tables">();
  const [said, setSaid] = useState("");
  const [sql, setSql] = useState<string>();
  const checks = useRef<HTMLUListElement>(null);
  const copy = useRef<HTMLSpanElement>(null);
  const read = async () => {
    const answer = await asOwner("/connection");
    if (!answer?.ok) return setTold("away");
    const at = Date.parse(answer.headers.get("date") ?? "");
    const off = Math.round((Date.now() - at) / 1000);
    setClock(
      Number.isNaN(at)
        ? "Not known"
        : Math.abs(off) <= 2
          ? "As your server’s"
          : `${count(Math.abs(off))} s ${off > 0 ? "ahead" : "behind"}`,
    );
    setTold((await answer.json()) as Told);
  };
  useEffect(() => {
    if (seen) void read();
    // Only its coming into sight has it read again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seen]);

  const lines = () => [...(checks.current?.children ?? [])] as HTMLElement[];
  /** What was found the last time is of the last time. */
  const clean = () => {
    for (const { dataset } of lines()) {
      delete dataset.done;
      delete dataset.wrong;
    }
  };
  const test = ({ currentTarget: key }: { currentTarget: Element }) =>
    waits(key, () => tested(key));
  const tested = async (key: Element) => {
    setBusy("test");
    setSaid("");
    clean();
    const answer = await asOwner("/connection/test", { method: "POST" });
    if (!answer?.ok) {
      setSaid("Your server cannot be reached.");
      setBusy(undefined);
      return void shake(key);
    }
    const { checks: found } = (await answer.json()) as ConnectionTest;
    for (const [i, [id]] of CHECKS.entries()) {
      const check = found.find((each) => each.id === id);
      const line = lines()[i] as HTMLElement;
      // What comes after one that failed may not have been looked at.
      if (!check) continue;
      line.dataset[check.ok ? "done" : "wrong"] = "";
      await (check.ok ? stamp(line.querySelector("b span") as Element, line) : shake(line));
      await wait(110);
    }
    const wrong = found.find((each) => !each.ok);
    setSaid(wrong ? wrong.message : "All of it works.");
    if (wrong) void shake(key);
    setBusy(undefined);
    void read();
  };
  const update = ({ currentTarget: key }: { currentTarget: Element }) =>
    waits(key, () => updated(key));
  const updated = async (key: Element) => {
    setBusy("tables");
    setSaid("");
    clean();
    const answer = await asOwner("/setup/migrate", { method: "POST" });
    const made = answer?.ok ? ((await answer.json()) as MigrateResponse) : undefined;
    setBusy(undefined);
    if (!made) {
      setSaid("Your server cannot be reached.");
      return void shake(key);
    }
    if (made.ok) {
      settle("page", () => setSql(undefined));
      const { length } = made.applied;
      setSaid(
        length === 0
          ? "The tables were up to date already."
          : `${length === 1 ? "One change was" : `${count(length)} changes were`} made to the tables.`,
      );
      return void read();
    }
    if (made.method !== "manual") {
      setSaid(made.message);
      return void shake(key);
    }
    void read();
    const script = await asOwner("/setup/sql");
    const text = script?.ok ? await script.text() : "";
    settle("page", () => setSql(text));
    setSaid(sql === undefined ? "Your server has no way in to do it by itself." : made.message);
    if (sql !== undefined) void shake(key);
  };

  const known = told === "away" ? undefined : told;
  const nothing = told === "away" ? "Not known" : "…";
  const behind = known && known.schema_version !== known.latest_version;
  return (
    <>
      <h3>Your Supabase</h3>
      <dl className="facts" data-waits={told === undefined ? "" : undefined}>
        <Fact name="Where it is">
          <Line>{known ? new URL(known.supabase_url).host : nothing}</Line>
        </Fact>
        <Fact name="From your server">
          <Line>
            {!known
              ? told === "away"
                ? "Your server is not reached"
                : "…"
              : known.reachable
                ? `Answers in ${count(known.answered_ms ?? 0)} ms`
                : "Does not answer"}
          </Line>
        </Fact>
        <Fact name="Its tables">
          <Line>
            {!known
              ? nothing
              : known.schema_version === null
                ? "Not known"
                : behind
                  ? `Version ${known.schema_version} of ${known.latest_version}`
                  : `Version ${known.schema_version}, the newest`}
          </Line>
        </Fact>
        <Fact name="Kept up to date">
          <Line>
            {known ? (known.updates === "manual" ? "By you, by hand" : "By itself") : nothing}
          </Line>
        </Fact>
        <Fact name="The key to its keys">
          <Line>
            {known ? (known.secret_from === "env" ? "APP_SECRET" : "A file beside them") : nothing}
          </Line>
        </Fact>
        <Fact name="This device’s clock">
          <Line>{clock ?? nothing}</Line>
        </Fact>
      </dl>
      {known?.reset_passcode_set && (
        <p className="alarm" role="alert">
          <code>RESET_PASSCODE</code> is still set. Take it out of the server’s environment, or your
          passcode is cleared the next time it starts.
        </p>
      )}
      <ul className="checks" ref={checks} aria-label="Checks">
        {CHECKS.map(([id, name]) => (
          <li key={id}>
            <b>
              <span>×</span>
            </b>
            {name}
          </li>
        ))}
      </ul>
      {/* Room is kept for what is said, so that nothing below it moves. */}
      <p className="note two-lines" role="status">
        {busy === "test" ? "Asking it" : busy === "tables" ? "Looking at the tables" : said}
      </p>
      <div className="two-keys">
        <Key disabled={busy !== undefined} onClick={(event) => void test(event)}>
          Test it
        </Key>
        <Key main={behind} disabled={busy !== undefined} onClick={(event) => void update(event)}>
          {sql === undefined ? "Update the tables" : "Check again"}
        </Key>
        <Key
          disabled={busy !== undefined}
          onClick={() =>
            void navigator.clipboard?.writeText(report()).then(
              () => setSaid("The report is copied. It has no keys in it."),
              () => setSaid("Your browser did not let it be copied."),
            )
          }
        >
          Copy a report
        </Key>
      </div>
      {sql !== undefined && (
        <div className="coupon">
          <p>
            <b>Setup SQL</b>
            <span>{size(sql.length)}</span>
          </p>
          <code className="script">{sql.slice(0, 600)}…</code>
          <p className="by-hand">Run all of it in your Supabase’s SQL editor, and check again.</p>
          <Key
            onClick={() =>
              void navigator.clipboard?.writeText(sql).then(
                () => copy.current && typeset(copy.current, "Copied"),
                () => undefined,
              )
            }
          >
            <span ref={copy}>Copy it</span>
          </Key>
        </div>
      )}
    </>
  );
}

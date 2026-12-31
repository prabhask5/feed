"use client";

// Setting up (spec 01), in three sheets, on a server that has nothing in it yet: where the papers
// live, a passcode, and two small things. A check is ticked when it has really passed.
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { follow, shake, stamp, Stage, wait } from "@feed/press";
import type {
  CheckFieldRequest,
  ConnectResponse,
  FieldCheck,
  MigrateResponse,
  Session,
  SetupState,
} from "@feed/shared/api";
import { weekday } from "@feed/shared/edition/words";
import { type Answer, call, thisDevice } from "@/lib/client/api";
import { base } from "@/lib/client/demo";
import { stampSeen, writeLock } from "@/lib/client/lock";
import { canHavePasskeys } from "@/lib/client/passkey";
import { asOwner } from "@/lib/client/owner";
import { makeVerifier } from "@/lib/client/verifier";
import { leaveFrom } from "@/lib/edition/arrive";
import { settle } from "@/lib/edition/settle";
import { waits } from "@/lib/edition/waits";
import { minds } from "@/lib/edition/keyboard";
import { todayHere } from "@/lib/edition/today";
import { Choosing, type Refusal } from "./choosing";
import { changePasscode } from "./renewing";
import { Offer } from "./offer";
import { Icon, Key } from "./parts";
import { Sign } from "./signs";
import { PlaceSwitch, WeatherSwitch } from "./rows";

const STEPS = ["one", "two", "three"] as const;
const CONNECTED = ["Reached it", "Both keys work", "Live updates are on", "Tables are ready"];

export function Setup() {
  const root = useRef<HTMLDivElement>(null);
  const stage = useRef<Stage>(null);
  const [today, setToday] = useState<string>();
  const [state, setState] = useState<SetupState>();
  const [step, setStep] = useState(0);
  const [done, setDone] = useState(0);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState("");
  const [manual, setManual] = useState(false);
  const [quiet, setQuiet] = useState(false);
  /** A passcode has been chosen, and a passkey is offered. */
  const [isOffered, setIsOffered] = useState(false);
  /** How often the passcode's page has been come back to: it begins with empty squares each time. */
  const [again, setAgain] = useState(0);

  useEffect(() => {
    setToday(todayHere());
    const on = (stage.current = new Stage(root.current as HTMLDivElement));
    const unmind = minds(on.root);
    void call<SetupState>("/setup/state").then((answer) => {
      if (!answer.ok) return setSaid(answer.message);
      if (answer.data.stage === "complete") return location.replace("/signin");
      setState(answer.data);
      // The tables were made before the page was closed: what is left is the passcode.
      if (answer.data.stage === "passcode") {
        // The squares hear the keyboard before they are seen: the first digit may come at once.
        flushSync(() => setStep(1));
        on.show("two");
      }
    });
    return unmind;
  }, []);

  const on = (name: string) => (stage.current as Stage).view(name);
  /** Ticks the first checks of a step, one after another. */
  const tick = async (from: number, to: number) => {
    const lines = on(STEPS[step] as string).querySelectorAll(".checks li");
    for (let i = from; i < to; i++) {
      const line = lines[i] as HTMLElement;
      line.dataset.done = "";
      await stamp(line.querySelector("b span") as Element, line);
      await wait(120);
    }
    return to;
  };
  const next = async () => {
    setDone(step + 1);
    await wait(480);
    setSaid("");
    setBusy(false);
    setStep(step + 1);
    const name = STEPS[step + 1] as string;
    await stage.current?.next(() => follow(stage.current as Stage, name));
    on(name).focus({ preventScroll: true });
  };
  const fail = (message: string) => {
    setBusy(false);
    // (What a field says of itself is not said again.)
    const isKnown = [...on("one").querySelectorAll(".field small")].some(
      (each) => each.textContent === message,
    );
    setSaid(isKnown ? "" : message);
    void shake(on(STEPS[step] as string).querySelector("[data-go]") as Element);
  };

  /** For whoever comes back to the first page, which was opened with the keys saved already. */
  const [hasTables, setHasTables] = useState(false);
  /** The one that was chosen, for whoever comes back and chooses another. */
  const chosen = useRef<string>(undefined);
  /** Setup is anybody's until there is a passcode. Whoever comes back after that is its owner, and says so. */
  const ask = async <T,>(path: string, body: unknown): Promise<Answer<T>> => {
    if (chosen.current === undefined) return call<T>(path, body);
    const answer = await asOwner(path, { method: "POST", body });
    const data = (await answer?.json().catch(() => undefined)) as T | undefined;
    if (answer?.ok && data) return { ok: true, data };
    return { ok: false, code: "internal_error", message: "Your server cannot be reached." };
  };
  /** What is wrong with one field, as it is left. */
  const look = async (field: CheckFieldRequest["field"], form: HTMLFormElement) => {
    const typed = Object.fromEntries(new FormData(form)) as Record<string, string>;
    const answer = await ask<FieldCheck>("/setup/check", { ...typed, field });
    return answer.ok ? answer.data : undefined;
  };

  /** What there is to be ticked: with the keys saved already, only the tables. */
  const lines = state?.stage === "database" ? CONNECTED.slice(3) : CONNECTED;
  /** What was ticked the last time is of the last time. */
  const untick = () => {
    for (const line of on("one").querySelectorAll<HTMLElement>(".checks li"))
      delete line.dataset.done;
  };
  const connect = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    if (!busy) void waits(form.querySelector("[data-go]") as Element, () => connected(form));
  };
  const connected = async (form: HTMLFormElement) => {
    const empty = [...form.querySelectorAll("input")].find(
      (each) => each.required && !each.value.trim(),
    );
    if (empty) {
      empty.focus();
      return fail("All three are needed.");
    }
    const typed = Object.fromEntries(
      [...new FormData(form)].filter(([, value]) => String(value).trim() !== ""),
    );
    setBusy(true);
    setSaid("");
    untick();
    setQuiet(false);
    // (Keys that were saved before the page was opened are not asked for again. Those that were typed
    // stay where they are, and are tried again with the rest.)
    if (state?.stage !== "database") {
      const answer = await ask<ConnectResponse>("/setup/connect", typed);
      if (!answer.ok) return fail(answer.message);
      const { checks, ok } = answer.data;
      const passed = (id: string) => checks.some((check) => check.id === id && check.ok);
      if (passed("url")) await tick(0, 1);
      if (!ok) return fail(checks.find((check) => !check.ok && check.id !== "live")?.message ?? "");
      await tick(1, 2);
      if (passed("live")) await tick(2, 3);
      else setQuiet(true);
    }
    const made = await ask<MigrateResponse>("/setup/migrate", {});
    if (!made.ok) return fail(made.message);
    if (!made.data.ok) {
      setManual(made.data.method === "manual");
      return fail(made.data.method === "manual" ? "" : made.data.message);
    }
    await tick(lines.length - 1, lines.length);
    await next();
    setHasTables(true);
    setManual(false);
  };

  const keep = async (passcode: string, version: number) => {
    writeLock({
      // Off until the owner switches it on; what they chose comes with their settings.
      after: null,
      verifier: await makeVerifier(passcode),
      shape: { kind: "digits", length: passcode.length },
      version,
      stale: false,
      fails: 0,
      until: 0,
    });
    stampSeen();
  };
  /** Goes back a page. What was typed on it is still there. */
  const back = async () => {
    const name = STEPS[step - 1] as string;
    setSaid("");
    setIsOffered(false);
    setAgain(again + 1);
    setDone(step - 1);
    setStep(step - 1);
    await stage.current?.next(() => (stage.current as Stage).cover(name, undefined, -1));
    on(name).focus({ preventScroll: true });
  };
  const choose = async (passcode: string): Promise<Refusal | undefined> => {
    if (chosen.current !== undefined) {
      const changed = await changePasscode(chosen.current, passcode);
      if ("said" in changed) return { said: changed.said, ask: "fresh" };
      chosen.current = passcode;
      await keep(passcode, changed.version);
      await next();
      return undefined;
    }
    const made = await call<{ state?: SetupState }>("/setup/passcode", {
      passcode,
      confirm: passcode,
    });
    if (!made.ok) return { said: made.message, ask: "fresh" };
    const session = await call<Session>("/auth/passcode", { passcode, device: thisDevice() });
    // The passcode is set. What is left is to sign in with it, which has a page of its own.
    if (!session.ok) {
      location.replace("/signin");
      return undefined;
    }
    chosen.current = passcode;
    await keep(passcode, made.data.state?.passcode_version ?? 1);
    if (canHavePasskeys()) {
      await wait(480);
      setIsOffered(true);
    } else await next();
    return undefined;
  };

  const sheet = (at: number, title: string, about: string | undefined, children: ReactNode) => (
    <section
      className={`view setup-sheet paper-${today ? weekday(today) : 3}`}
      data-view={STEPS[at]}
      aria-label={title}
      tabIndex={-1}
      hidden={at > 0}
    >
      <div className="scroll" data-scroll>
        <div className="printed" data-body>
          {!(at === 1 && isOffered) && (
            <>
              <div className="top">
                <p>Setting up Feed</p>
                <p>{at + 1} of 3</p>
              </div>
              <div
                className="steps"
                aria-hidden="true"
                data-waits={at === 0 && state === undefined && !said ? "" : undefined}
              >
                {STEPS.map((name, i) => (
                  <i key={name} data-done={i <= Math.max(at, done) || undefined} />
                ))}
              </div>
            </>
          )}
          {about && (
            <>
              <h1 className="title">{title}</h1>
              <p className="say">{about}</p>
            </>
          )}
          {children}
        </div>
      </div>
    </section>
  );
  const checks = (lines: string[]) => (
    <ul className="checks">
      {lines.map((line) => (
        <li key={line} data-skipped={(quiet && line === CONNECTED[2]) || undefined}>
          <b>
            <span>×</span>
          </b>
          {quiet && line === CONNECTED[2] ? "No live updates; Feed asks instead" : line}
        </li>
      ))}
    </ul>
  );
  const backKey = (
    <Key className="key back-key" aria-label="Back" onClick={() => void back()}>
      <Icon name="back" />
    </Key>
  );
  const message = (
    <p className="setup-said" role="alert">
      {said}
    </p>
  );

  return (
    <div className="stage" ref={root}>
      {sheet(
        0,
        "Where do your papers live?",
        "Feed keeps everything in your own Supabase.",
        <form
          noValidate
          onSubmit={connect}
          onChange={() => {
            setSaid("");
            untick();
          }}
          data-unknown={(state === undefined && !said) || undefined}
        >
          {state?.unreadable && (
            <p className="say">
              A saved configuration is here, and it cannot be read: it was saved with another{" "}
              <code>APP_SECRET</code>. Put that one back, or go on and set Feed up again.
            </p>
          )}
          {state?.stage === "database" ? (
            <p className="say">
              {hasTables
                ? "Your keys are saved, and the tables are made."
                : "Your keys are saved. What is left is to make the tables."}
            </p>
          ) : (
            <>
              <Field
                name="supabase_url"
                label="Supabase address"
                onLook={look}
                fixed={state?.from_env.supabase_url}
                placeholder="https://database.example.com"
              />
              <Field
                name="anon_key"
                label="Publishable key (anon)"
                onLook={look}
                fixed={state?.from_env.anon_key}
              />
              <Field
                name="service_role_key"
                label="Secret key (service role)"
                onLook={look}
                fixed={state?.from_env.service_role_key}
                secret
              />
              <details className="more">
                <summary>The tables can’t be made with the keys alone?</summary>
                <Field
                  name="database_url"
                  label="Postgres connection string"
                  onLook={look}
                  fixed={state?.from_env.database_url}
                  secret
                  optional
                  placeholder="postgresql://postgres:…@host:5432/postgres"
                />
              </details>
            </>
          )}
          {checks(lines)}
          {manual && (
            <p className="say" role="alert">
              Feed has no way to make its tables itself. Open{" "}
              <a href="/api/v1/setup/sql" target="_blank" rel="noreferrer">
                the SQL
              </a>
              , run all of it in your Supabase’s SQL editor, and press this again.
            </p>
          )}
          {message}
          <Key main type="submit" data-go aria-disabled={busy || undefined}>
            {manual ? "Check again" : "Connect"}
          </Key>
        </form>,
      )}
      {sheet(
        1,
        "Choose a passcode",
        undefined,
        isOffered ? (
          <Offer onDone={() => void next()} />
        ) : (
          <>
            <Choosing
              key={again}
              first="fresh"
              on={step === 1}
              words={{
                now: ["", ""],
                fresh: ["Choose a passcode", ""],
                again: ["Once more", "So that it is the one you meant"],
              }}
              about={<p className="say">Six digits, or more. It opens Feed on every device.</p>}
              onChosen={choose}
            />
            {backKey}
          </>
        ),
      )}
      {sheet(
        2,
        "Two small things",
        "All of it is optional, and can change later.",
        <>
          <PlaceSwitch />
          <WeatherSwitch />
          <div className="made">
            <b>Two things to do on your server</b>
            <p>
              Switch off sign-ups in Supabase: <code>GOTRUE_DISABLE_SIGNUP=true</code>
            </p>
            <p>
              Back up the <code>/data</code> folder. The key to your settings is in it.
            </p>
          </div>
          <div className="onward">
            {backKey}
            <Key
              main
              data-go
              onClick={() => {
                leaveFrom("fresh");
                location.replace(base() || "/");
              }}
            >
              Print the first edition
            </Key>
          </div>
        </>,
      )}
      <div className="air" data-air aria-hidden="true" />
    </div>
  );
}

function Field({
  name,
  label,
  fixed = false,
  secret = false,
  optional = false,
  placeholder,
  onLook,
}: {
  name: string;
  label: string;
  /** Set by the server's environment: shown, not asked. */
  fixed?: boolean;
  secret?: boolean;
  optional?: boolean;
  placeholder?: string;
  /** Looks at what is in it as it is left. */
  onLook?: (
    field: CheckFieldRequest["field"],
    form: HTMLFormElement,
  ) => Promise<FieldCheck | undefined>;
}) {
  const [found, setFound] = useState<FieldCheck>();
  const looked = useRef("");
  /** Says it, or takes it back. What is under it makes room, and does not jump. */
  const say = (form: HTMLFormElement | null, now: FieldCheck | undefined) =>
    form && now?.message !== found?.message ? settle(form, () => setFound(now)) : setFound(now);
  const look = async (at: HTMLInputElement) => {
    const value = at.value.trim();
    if (!onLook || value === looked.current) return;
    looked.current = value;
    if (value === "" || !at.form) return say(at.form, undefined);
    const { form } = at;
    const answer = await waits(at.parentElement as Element, () =>
      onLook(name as CheckFieldRequest["field"], form),
    );
    // (What is in it by now may be something else.)
    if (looked.current !== value) return;
    say(at.form, answer);
    // What could not be told yet is looked at again when it is left again.
    if (answer?.ok === null) looked.current = "";
  };
  return (
    <div className="field" data-found={found?.ok ? "right" : found?.message ? "wrong" : undefined}>
      <label htmlFor={fixed ? undefined : name}>{label}</label>
      {fixed ? (
        <em>Set by the server</em>
      ) : (
        <span>
          <input
            id={name}
            name={name}
            type={secret ? "password" : "text"}
            inputMode={name.endsWith("url") ? "url" : undefined}
            required={!optional}
            placeholder={placeholder}
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            aria-invalid={found?.ok === false || undefined}
            onBlur={(event) => void look(event.currentTarget)}
            aria-describedby={found?.message ? `${name}-said` : undefined}
            onChange={(event) => found?.ok === false && say(event.currentTarget.form, undefined)}
          />
          <Sign name="done" />
        </span>
      )}
      {found?.message && (
        <small role="alert" id={`${name}-said`}>
          {found.message}
        </small>
      )}
    </div>
  );
}

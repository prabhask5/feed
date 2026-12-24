"use client";

// Setting up (spec 01), in three sheets, on a server that has nothing in it yet: where the papers
// live, a passcode, and two small things. A check is ticked when it has really passed.
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { shake, stamp, Stage, wait } from "@feed/press";
import type { ConnectResponse, MigrateResponse, Session, SetupState } from "@feed/shared/api";
import { weekday } from "@feed/shared/edition/words";
import { call, thisDevice } from "@/lib/client/api";
import { stampSeen, writeLock } from "@/lib/client/lock";
import { makeVerifier } from "@/lib/client/verifier";
import { leaveFrom } from "@/lib/edition/arrive";
import { todayHere } from "@/lib/edition/today";
import { Key, TextKey } from "./parts";
import { PlaceSwitch, WeatherSwitch } from "./rows";

const STEPS = ["one", "two", "three"] as const;
const CONNECTED = ["Reached it", "Both keys work", "Live updates are on", "Tables are ready"];
const CHOSEN = ["Your key is made", "This device is signed in"];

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

  useEffect(() => {
    setToday(todayHere());
    const on = (stage.current = new Stage(root.current as HTMLDivElement));
    void call<SetupState>("/setup/state").then((answer) => {
      if (!answer.ok) return setSaid(answer.message);
      if (answer.data.stage === "complete") return location.replace("/signin");
      setState(answer.data);
      // The tables were made before the page was closed: what is left is the passcode.
      if (answer.data.stage === "passcode") {
        setStep(1);
        on.show("two");
      }
    });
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
    await stage.current?.next(() => (stage.current as Stage).follow(name));
    on(name).focus({ preventScroll: true });
  };
  const fail = (message: string) => {
    setBusy(false);
    setSaid(message);
    void shake(on(STEPS[step] as string).querySelector("[data-go]") as Element);
  };

  const connect = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const typed = Object.fromEntries(
      [...new FormData(event.currentTarget)].filter(([, value]) => String(value).trim() !== ""),
    );
    setBusy(true);
    setSaid("");
    // The keys are saved once they work: a second try begins with the tables.
    if (state?.stage !== "database") {
      const answer = await call<ConnectResponse>("/setup/connect", typed);
      if (!answer.ok) return fail(answer.message);
      const { checks, ok } = answer.data;
      const passed = (id: string) => checks.some((check) => check.id === id && check.ok);
      if (passed("url")) await tick(0, 1);
      if (!ok) return fail(checks.find((check) => !check.ok && check.id !== "live")?.message ?? "");
      await tick(1, 2);
      if (passed("live")) await tick(2, 3);
      else setQuiet(true);
      setState(answer.data.state);
    }
    const made = await call<MigrateResponse>("/setup/migrate", {});
    if (!made.ok) return fail(made.message);
    if (!made.data.ok) {
      setManual(made.data.method === "manual");
      return fail(made.data.method === "manual" ? "" : made.data.message);
    }
    await tick(3, 4);
    setState(made.data.state);
    await next();
  };

  const choose = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const passcode = String(new FormData(event.currentTarget).get("passcode") ?? "");
    setBusy(true);
    setSaid("");
    const made = await call<{ state?: SetupState }>("/setup/passcode", {
      passcode,
      confirm: passcode,
    });
    if (!made.ok) return fail(made.message);
    await tick(0, 1);
    const session = await call<Session>("/auth/passcode", { passcode, device: thisDevice() });
    if (!session.ok) return fail(session.message);
    writeLock({
      // Off until the owner switches it on; what they chose comes with their settings.
      after: null,
      passkey: null,
      asked: false,
      verifier: await makeVerifier(passcode),
      shape:
        /^\d+$/.test(passcode) && passcode.length <= 12
          ? { kind: "digits", length: passcode.length }
          : { kind: "phrase", length: null },
      version: made.data.state?.passcode_version ?? 1,
      stale: false,
      fails: 0,
      until: 0,
    });
    stampSeen();
    await tick(1, 2);
    await next();
  };

  const sheet = (at: number, title: string, about: string, children: ReactNode) => (
    <section
      className={`view setup-sheet paper-${today ? weekday(today) : 3}`}
      data-view={STEPS[at]}
      aria-label={title}
      tabIndex={-1}
      hidden={at > 0}
    >
      <div className="scroll" data-scroll>
        <div className="printed" data-body>
          <div className="top">
            <p>Setting up Feed</p>
            <p>{at + 1} of 3</p>
          </div>
          <div className="steps" aria-hidden="true">
            {STEPS.map((name, i) => (
              <i key={name} data-done={i < Math.max(at, done) || undefined} />
            ))}
          </div>
          <h1 className="title">{title}</h1>
          <p className="say">{about}</p>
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
        <form onSubmit={(event) => void connect(event)}>
          {state?.unreadable && (
            <p className="say">
              A saved configuration is here, and it cannot be read: it was saved with another{" "}
              <code>APP_SECRET</code>. Put that one back, or go on and set Feed up again.
            </p>
          )}
          {state?.stage === "database" ? (
            <p className="say">Your keys are saved. What is left is to make the tables.</p>
          ) : (
            <>
              <Field
                name="supabase_url"
                label="Supabase address"
                fixed={state?.from_env.supabase_url}
                placeholder="https://database.example.com"
              />
              <Field name="anon_key" label="Anon key" fixed={state?.from_env.anon_key} />
              <Field
                name="service_role_key"
                label="Service role key"
                fixed={state?.from_env.service_role_key}
                secret
              />
              <details className="more">
                <summary>The tables can’t be made with the keys alone?</summary>
                <Field
                  name="database_url"
                  label="Postgres connection string"
                  fixed={state?.from_env.database_url}
                  secret
                  optional
                  placeholder="postgresql://postgres:…@host:5432/postgres"
                />
              </details>
            </>
          )}
          {checks(CONNECTED)}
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
        "Six digits or more. It opens Feed on every device, and there is no other way in.",
        <form onSubmit={(event) => void choose(event)}>
          <Passcode name="passcode" label="Passcode" fresh />
          {checks(CHOSEN)}
          {message}
          <Key main type="submit" data-go aria-disabled={busy || undefined}>
            Set it
          </Key>
        </form>,
      )}
      {sheet(
        2,
        "Two small things",
        "Both are optional, and both can change later.",
        <>
          <PlaceSwitch />
          <WeatherSwitch />
          <Key
            main
            data-go
            onClick={() => {
              leaveFrom("fresh");
              location.replace("/");
            }}
          >
            Print the first edition
          </Key>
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
}: {
  name: string;
  label: string;
  /** Set by the server's environment: shown, not asked. */
  fixed?: boolean;
  secret?: boolean;
  optional?: boolean;
  placeholder?: string;
}) {
  return (
    <label className="field">
      {label}
      {fixed ? (
        <em>Set by the server</em>
      ) : (
        <input
          name={name}
          type={secret ? "password" : "text"}
          inputMode={name.endsWith("url") ? "url" : undefined}
          required={!optional}
          placeholder={placeholder}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
        />
      )}
    </label>
  );
}

/** A passcode being typed. It can be looked at: one typed wrong and never seen opens nothing. */
export function Passcode({
  name,
  label,
  fresh,
}: {
  name: string;
  label: string;
  /** A new one, which a password manager may offer to keep. */
  fresh?: boolean;
}) {
  const [seen, setSeen] = useState(false);
  return (
    <div className="field passcode">
      <label htmlFor={`field-${name}`}>{label}</label>
      <input
        id={`field-${name}`}
        name={name}
        type={seen ? "text" : "password"}
        autoComplete={fresh ? "new-password" : "current-password"}
        required
        maxLength={200}
      />
      <TextKey aria-label={`${seen ? "Hide" : "Show"}: ${label}`} onClick={() => setSeen(!seen)}>
        {seen ? "Hide" : "Show"}
      </TextKey>
    </div>
  );
}

"use client";

// The setup wizard: connect a Supabase, prepare its database, choose a passcode. It runs
// once, on a server that has nothing in it yet.
import { type FormEvent, useEffect, useState } from "react";
import type { ConnectResponse, MigrateResponse, SetupState } from "@feed/shared/api";
import { call } from "@/lib/client/api";

const STEPS = ["connect", "database", "passcode"] as const;
const TITLES = {
  connect: "Connect your Supabase",
  database: "Prepare the database",
  passcode: "Choose a passcode",
};

export function Setup() {
  const [state, setState] = useState<SetupState>();
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState("");
  const [checks, setChecks] = useState<ConnectResponse["checks"]>([]);
  const [manual, setManual] = useState(false);

  useEffect(() => {
    void call<SetupState>("/setup/state").then((answer) => {
      if (!answer.ok) return setSaid(answer.message);
      if (answer.data.stage === "complete") return location.replace("/signin");
      setState(answer.data);
    });
  }, []);

  const fields = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    return Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
  };
  const run = async <T extends { state?: SetupState }>(
    path: string,
    body: unknown,
    then: (data: T) => void,
  ) => {
    setBusy(true);
    setSaid("");
    const answer = await call<T>(path, body);
    setBusy(false);
    if (!answer.ok) return setSaid(answer.message);
    if (answer.data.state) setState(answer.data.state);
    then(answer.data);
  };

  const connect = (event: FormEvent<HTMLFormElement>) => {
    const typed = fields(event);
    const body = Object.fromEntries(
      Object.entries(typed).filter(([, value]) => value.trim() !== ""),
    );
    void run<ConnectResponse>("/setup/connect", body, (data) => {
      setChecks(data.checks);
      if (!data.ok) setSaid("Something there is not right yet.");
    });
  };
  const migrate = () =>
    void run<MigrateResponse>("/setup/migrate", {}, (data) => {
      setManual(!data.ok && data.method === "manual");
      setSaid(data.ok ? "" : data.message);
    });
  const choose = (event: FormEvent<HTMLFormElement>) => {
    const { passcode = "", confirm = "" } = fields(event);
    void run<{ ok: true; state?: SetupState }>("/setup/passcode", { passcode, confirm }, () =>
      location.replace("/signin"),
    );
  };

  const stage = state?.stage === "complete" ? undefined : state?.stage;
  return (
    <div className="setup">
      <h1 className="lock-title">Feed</h1>
      <p className="lock-hint">setting up your sketchbook</p>
      <ol className="setup-steps" aria-label="Steps">
        {STEPS.map((step, i) => (
          <li key={step} aria-current={step === stage ? "step" : undefined}>
            {i + 1}. {TITLES[step]}
          </li>
        ))}
      </ol>
      <div className="setup-step">
        {state?.unreadable && (
          <p className="setup-note">
            A saved configuration is here, and it cannot be read: it was saved with another{" "}
            <code>APP_SECRET</code>. Put that one back, or go on and set Feed up again.
          </p>
        )}
        {stage === "connect" && (
          <form onSubmit={connect}>
            <h2>{TITLES.connect}</h2>
            <p className="setup-note">
              Your thoughts are kept in a Supabase of your own. These are in its settings, under
              API.
            </p>
            <Field
              name="supabase_url"
              label="Supabase URL"
              fixed={state?.from_env.supabase_url}
              placeholder="https://database.example.com"
            />
            <Field name="anon_key" label="Anon key" fixed={state?.from_env.anon_key} secret />
            <Field
              name="service_role_key"
              label="Service role key"
              fixed={state?.from_env.service_role_key}
              secret
            />
            <Field
              name="database_url"
              label="Postgres connection string (optional)"
              fixed={state?.from_env.database_url}
              secret
              optional
              placeholder="postgresql://postgres:…@host:5432/postgres"
            />
            <ul className="setup-checks">
              {checks.map((check) => (
                <li key={check.id + check.label} data-ok={check.ok}>
                  <strong>{check.label}.</strong> {check.message}
                </li>
              ))}
            </ul>
            <button type="submit" className="stamp-button" disabled={busy}>
              Check and save
            </button>
          </form>
        )}
        {stage === "database" && (
          <div>
            <h2>{TITLES.database}</h2>
            <p className="setup-note">
              Feed makes its own tables, all named <code>fd_…</code>, beside whatever else the
              database holds.
            </p>
            {manual && (
              <p className="setup-note">
                Feed has no way in to do it itself. Open{" "}
                <a href="/api/v1/setup/sql" target="_blank" rel="noreferrer">
                  the SQL
                </a>
                , run all of it in your Supabase SQL editor, then check again.
              </p>
            )}
            <button type="button" className="stamp-button" disabled={busy} onClick={migrate}>
              {manual ? "Check again" : "Prepare it"}
            </button>
          </div>
        )}
        {stage === "passcode" && (
          <form onSubmit={choose}>
            <h2>{TITLES.passcode}</h2>
            <p className="setup-note">
              Six or more digits, or a phrase. It opens Feed on every device, and there is no other
              way in.
            </p>
            <Field name="passcode" label="Passcode" secret fresh />
            <Field name="confirm" label="Once more" secret fresh />
            <button type="submit" className="stamp-button" disabled={busy}>
              Keep it
            </button>
          </form>
        )}
        <p className="setup-said" role="alert">
          {busy ? "working…" : said}
        </p>
      </div>
    </div>
  );
}

function Field({
  name,
  label,
  fixed = false,
  secret = false,
  optional = false,
  fresh = false,
  placeholder,
}: {
  name: string;
  label: string;
  /** Set by the server's environment: shown, not asked. */
  fixed?: boolean;
  secret?: boolean;
  optional?: boolean;
  /** A new secret, which a password manager may offer to keep. */
  fresh?: boolean;
  placeholder?: string;
}) {
  return (
    <label className="setup-field">
      <span>{label}</span>
      {fixed ? (
        <em>set by the server</em>
      ) : (
        <input
          className="line-field"
          name={name}
          type={secret ? "password" : "url"}
          required={!optional}
          placeholder={placeholder}
          autoComplete={fresh ? "new-password" : "off"}
          autoCapitalize="off"
          spellCheck={false}
        />
      )}
    </label>
  );
}

"use client";

// The ways to write without opening Feed (specs 13 and 15), and the tokens they sign in with. A
// token is a coupon to cut out: it is shown once, when it is made, and after that only its first
// letters are.
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { cutOut, typeset } from "@feed/press";
import type { ApiToken } from "@feed/shared/api";
import { asOwner } from "@/lib/client/owner";
import { Arriving, dayInWords, recall, remember } from "../arriving";
import { Key } from "../parts";

const SHORTCUT = "My Shortcut";

export function Anywhere() {
  const [tokens, setTokens] = useState(() => recall<ApiToken>("tokens"));
  const [name, setName] = useState("");
  const [made, setMade] = useState<{ name: string; token: string }>();
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState("");
  const [{ origin, zone }, setHere] = useState({ origin: "", zone: "" });
  const form = useRef<HTMLFormElement>(null);
  const coupon = useRef<HTMLDivElement>(null);
  const copy = useRef<HTMLSpanElement>(null);
  const read = async () => {
    const answer = await asOwner("/tokens");
    const found = answer?.ok ? ((await answer.json()) as { tokens: ApiToken[] }).tokens : undefined;
    if (found) remember("tokens", found);
    else setSaid("Tokens are kept on your server, and it cannot be reached just now.");
    return found;
  };
  useEffect(() => {
    setHere({
      origin: location.origin,
      zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    });
    void read().then((found) => setTokens((was) => found ?? was ?? []));
  }, []);
  const make = async () => {
    if (busy) return;
    setBusy(true);
    const called = name.trim() || SHORTCUT;
    const answer = await asOwner("/tokens", { method: "POST", body: { name: called } });
    setBusy(false);
    if (!answer?.ok) return setSaid("The token could not be made.");
    const { token } = (await answer.json()) as { token: string };
    setSaid("");
    await cutOut(
      form.current as HTMLFormElement,
      () => flushSync(() => setMade({ name: called, token })),
      () => coupon.current as HTMLDivElement,
    );
    // The new one is among the others from the next time on: until then it is the coupon.
    void read();
  };
  const revoke = async (id: string) => {
    const answer = await asOwner(`/tokens/${id}`, { method: "DELETE" });
    if (!answer?.ok) return setSaid("The token could not be stopped.");
    const found = await read();
    if (found) setTokens(found.filter((each) => tokens?.some((had) => had.id === each.id)));
  };
  return (
    <>
      <p className="say">
        A Shortcut, a script or a button on the wall can print a thought without opening Feed. Each
        gets a token of its own.
      </p>
      <h3>Tokens</h3>
      <Arriving
        what="tokens"
        label="Tokens"
        lines={tokens}
        line={(token) => (
          <>
            <span>
              {token.name}
              <small>
                {token.hint}…,{" "}
                {token.last_used_at ? `used ${dayInWords(token.last_used_at)}` : "never used"}
              </small>
            </span>
            <button
              type="button"
              className="small-key"
              aria-label={`Stop it: ${token.name}`}
              onClick={() => void revoke(token.id)}
            >
              Stop it
            </button>
          </>
        )}
        guess={() => (
          <>
            <span>
              {SHORTCUT}
              <small>fd_1234…, used today</small>
            </span>
            <button type="button" className="small-key" tabIndex={-1}>
              Stop it
            </button>
          </>
        )}
      />
      {made ? (
        <div className="coupon" role="group" aria-label="The new token" ref={coupon}>
          <p>
            <b>{made.name}</b>
            <span>Shown this once</span>
          </p>
          <code>{made.token}</code>
          <Key
            onClick={() =>
              void navigator.clipboard?.writeText(made.token).then(
                () => copy.current && typeset(copy.current, "Copied"),
                () => undefined,
              )
            }
          >
            <span ref={copy}>Copy it</span>
          </Key>
        </div>
      ) : (
        <form
          className="cutting"
          ref={form}
          onSubmit={(event) => {
            event.preventDefault();
            void make();
          }}
        >
          <label htmlFor="token-name">What is the new one for?</label>
          <div>
            <input
              id="token-name"
              value={name}
              maxLength={120}
              placeholder={SHORTCUT}
              autoComplete="off"
              onChange={(event) => setName(event.target.value)}
            />
            <Key type="submit" aria-disabled={busy || undefined}>
              Make a token
            </Key>
          </div>
        </form>
      )}
      <p className="say">
        Whoever has a token can read and write everything here. Stop one and it is shut out at once.
      </p>
      {said && (
        <p className="note" role="status">
          {said}
        </p>
      )}
      <h3>On an iPhone</h3>
      <p className="say">
        A Shortcut can ask for a thought, or hear one, and print it. Put it on the Action button, on
        the Lock Screen or on the back of the phone.
      </p>
      <ol className="how">
        <li>Make a token above, and copy it.</li>
        <li>
          In Shortcuts, add <b>Ask for Input</b>, then <b>Get Contents of URL</b>.
        </li>
        <li>
          The address is <code>{origin}/api/v1/thoughts</code>, the method is POST.
        </li>
        <li>
          Add the header <code>Authorization</code> with <code>Bearer</code> and your token.
        </li>
        <li>
          The body is JSON, with three text fields: <code>body</code>, the input you asked for;{" "}
          <code>tz</code>, <code>{zone}</code>; and <code>source</code>, <code>shortcut</code>.
        </li>
      </ol>
      <h3>From a link</h3>
      <p className="say">
        <code>{origin}/new?text=…</code> opens a page with those words already on it.
      </p>
      <h3>From a program</h3>
      <p className="say">
        What the API can do is at <code>{origin}/api/v1/openapi.json</code>.
      </p>
    </>
  );
}

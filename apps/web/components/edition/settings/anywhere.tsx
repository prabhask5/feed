"use client";

// The ways to write without opening Feed (specs 13 and 15), and the tokens they sign in with. A
// token is shown once, when it is made; after that only its first letters are.
import { useEffect, useState } from "react";
import type { ApiToken } from "@feed/shared/api";
import { asOwner } from "@/lib/client/owner";
import { Key } from "../parts";

export function Anywhere() {
  const [tokens, setTokens] = useState<ApiToken[]>();
  const [name, setName] = useState("");
  const [made, setMade] = useState<string>();
  const [copied, setCopied] = useState(false);
  const [said, setSaid] = useState("");
  const [{ origin, zone }, setHere] = useState({ origin: "", zone: "" });
  const read = async () => {
    const answer = await asOwner("/tokens");
    if (answer?.ok) setTokens(((await answer.json()) as { tokens: ApiToken[] }).tokens);
    else setSaid("Tokens are kept on your server, and it cannot be reached just now.");
  };
  useEffect(() => {
    setHere({
      origin: location.origin,
      zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    });
    void read();
  }, []);
  const make = async () => {
    const answer = await asOwner("/tokens", { method: "POST", body: { name } });
    if (!answer?.ok) return setSaid("The token could not be made.");
    setMade(((await answer.json()) as { token: string }).token);
    setCopied(false);
    setName("");
    setSaid("");
    await read();
  };
  const revoke = async (id: string) => {
    const answer = await asOwner(`/tokens/${id}`, { method: "DELETE" });
    if (!answer?.ok) return setSaid("The token could not be stopped.");
    setMade(undefined);
    await read();
  };
  return (
    <>
      <h3>On an iPhone</h3>
      <p className="say">
        A Shortcut can ask for a thought, or hear one, and print it without opening Feed. Put it on
        the Action button, on the Lock Screen or on the back of the phone.
      </p>
      <ol className="how">
        <li>Make a token below, and copy it.</li>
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
      <h3>Tokens</h3>
      <form
        className="one-line"
        onSubmit={(event) => {
          event.preventDefault();
          if (name.trim()) void make();
        }}
      >
        <input
          aria-label="A name for a new token"
          value={name}
          maxLength={120}
          placeholder="My Shortcut"
          onChange={(event) => setName(event.target.value)}
        />
        <Key type="submit" disabled={!name.trim()}>
          Make a token
        </Key>
      </form>
      {made && (
        <div className="made" role="group" aria-label="The new token">
          <p>This is shown once.</p>
          <code>{made}</code>
          <Key
            onClick={() =>
              void navigator.clipboard?.writeText(made).then(
                () => setCopied(true),
                () => undefined,
              )
            }
          >
            {copied ? "Copied" : "Copy"}
          </Key>
        </div>
      )}
      <p className="note" role="status">
        {said}
      </p>
      <ul className="list" aria-label="Tokens">
        {tokens?.map((token) => (
          <li key={token.id}>
            <span>
              {token.name}
              <small>
                {token.hint}…,{" "}
                {token.last_used_at ? `last used ${token.last_used_at.slice(0, 10)}` : "never used"}
              </small>
            </span>
            <button
              type="button"
              className="small-key"
              aria-label={`Stop: ${token.name}`}
              onClick={() => void revoke(token.id)}
            >
              Stop it
            </button>
          </li>
        ))}
      </ul>
      <p className="say">
        A program with a token can read and write everything here. Stop one and it is shut out at
        once. What the API can do is at <code>{origin}/api/v1/openapi.json</code>.
      </p>
    </>
  );
}

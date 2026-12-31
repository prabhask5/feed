"use client";

// The API tokens (specs 15 and 22): what an app or a script signs in with. A token is shown once,
// beside the address, which is all that an iPhone app asks for; after that only its first letters are.
import { useState } from "react";
import type { ApiToken } from "@feed/shared/api";
import { asOwner } from "@/lib/client/owner";
import { settle } from "@/lib/edition/settle";
import { isWaiting, waits } from "@/lib/edition/waits";
import { Arriving, dayInWords, recall, remember, useServer } from "../arriving";
import { useAsk } from "../ask";
import { Key } from "../parts";
import { Copies } from "./copies";

const APP = "iPhone app";
const AWAY = "Tokens are kept on your server, and it cannot be reached just now.";

/** The tokens as the server has them, or nothing when it cannot be asked. */
export async function readTokens(): Promise<ApiToken[] | undefined> {
  const answer = await asOwner("/tokens");
  if (!answer?.ok) return undefined;
  const { tokens } = (await answer.json()) as { tokens: ApiToken[] };
  remember("tokens", tokens);
  return tokens;
}

export function Tokens() {
  const [tokens, setTokens] = useState(() => recall<ApiToken>("tokens"));
  const [name, setName] = useState("");
  const [made, setMade] = useState<{ name: string; token: string }>();
  const [said, setSaid] = useState("");
  const [asking, ask] = useAsk();
  const read = async () => {
    const found = await readTokens();
    setSaid((was) => (!found ? AWAY : was === AWAY ? "" : was));
    setTokens((was) => found ?? was ?? []);
    return !!found;
  };
  useServer(read);
  const make = async (key: Element) => {
    if (isWaiting(key)) return;
    const called = name.trim() || APP;
    const answer = await waits(key, () =>
      asOwner("/tokens", { method: "POST", body: { name: called } }),
    );
    if (!answer?.ok) return setSaid("The token could not be made.");
    const { token } = (await answer.json()) as { token: string };
    settle("page", () => {
      setSaid("");
      setName("");
      setMade({ name: called, token });
    });
    document.querySelector('[data-view="page"] [data-scroll]')?.scrollTo({ top: 0 });
    await read();
  };
  const stop = async (token: ApiToken, key: Element) => {
    if (isWaiting(key)) return;
    const isSure = await ask({
      question: `Stop “${token.name}”?`,
      about: "Whatever uses it is shut out at once.",
      verb: "Stop it",
    });
    if (!isSure) return;
    setSaid("");
    const isStopped = await waits(
      key,
      async () => {
        const answer = await asOwner(`/tokens/${token.id}`, { method: "DELETE" });
        if (!answer?.ok) return false;
        await read();
        return true;
      },
      Boolean,
    );
    if (!isStopped) return setSaid("The token could not be stopped.");
    // One that was stopped is of no use to anybody.
    if (made && token.hint && made.token.startsWith(token.hint))
      settle("page", () => setMade(undefined));
  };
  return (
    <>
      {asking}
      <p className="say">
        For your iPhone app, a Shortcut or a script. Whoever has one can read and write everything
        here.
      </p>
      {made && (
        <div className="made" role="group" aria-label="The new token">
          <b>For {made.name === APP ? `the ${APP}` : made.name}</b>
          <p>
            {made.name === APP ? "Type both into the app once. " : ""}The token is shown only now.
          </p>
          <Copies name="Address">{location.origin}</Copies>
          <Copies name="Token">{made.token}</Copies>
        </div>
      )}
      <Arriving
        what="tokens"
        label="API tokens"
        lines={tokens}
        line={(token) => (
          <>
            <span>
              <span className="called">{token.name}</span>
              <small>
                {token.hint}…,{" "}
                {token.last_used_at ? `used ${dayInWords(token.last_used_at)}` : "never used"}
              </small>
            </span>
            <button
              type="button"
              className="small-key"
              aria-label={`Stop it: ${token.name}`}
              onClick={(event) => void stop(token, event.currentTarget)}
            >
              Stop it
            </button>
          </>
        )}
        guess={() => (
          <>
            <span>
              {APP}
              <small>fd_1234…, used today</small>
            </span>
            <button type="button" className="small-key" tabIndex={-1}>
              Stop it
            </button>
          </>
        )}
      />
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void make(event.currentTarget.querySelector("[type=submit]") as Element);
        }}
      >
        <label className="field">
          What is the new one for?
          <input
            id="token-name"
            value={name}
            maxLength={120}
            placeholder={APP}
            autoComplete="off"
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <Key main type="submit">
          Make a token
        </Key>
      </form>
      <p className="note" role="status">
        {said}
      </p>
    </>
  );
}

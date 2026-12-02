"use client";

// API tokens (spec 15), in Settings: what another program, such as the iOS Shortcut, signs
// in with. A token is shown once, when it is made; after that only its first letters are.
import { useEffect, useState } from "react";
import type { ApiToken } from "@feed/shared/api";

async function asOwner(
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<Response | undefined> {
  try {
    const session = await fetch("/api/v1/auth/session", { cache: "no-store" });
    if (!session.ok) return undefined;
    const { access_token } = (await session.json()) as { access_token: string };
    return await fetch(`/api/v1${path}`, {
      method: init.method ?? "GET",
      headers: { Authorization: `Bearer ${access_token}`, "Content-Type": "application/json" },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      cache: "no-store",
    });
  } catch {
    return undefined;
  }
}

export function Tokens() {
  const [tokens, setTokens] = useState<ApiToken[]>();
  const [name, setName] = useState("");
  const [made, setMade] = useState<string>();
  const [said, setSaid] = useState("");
  const read = async () => {
    const answer = await asOwner("/tokens");
    if (answer?.ok) setTokens(((await answer.json()) as { tokens: ApiToken[] }).tokens);
    else setSaid("Tokens are kept on the server, which cannot be reached just now.");
  };
  useEffect(() => {
    void read();
  }, []);
  const make = async () => {
    const answer = await asOwner("/tokens", { method: "POST", body: { name } });
    if (!answer?.ok) return setSaid("The token could not be made.");
    setMade(((await answer.json()) as { token: string }).token);
    setName("");
    setSaid("");
    await read();
  };
  const revoke = async (id: string) => {
    const answer = await asOwner(`/tokens/${id}`, { method: "DELETE" });
    if (!answer?.ok) return setSaid("The token could not be revoked.");
    setMade(undefined);
    await read();
  };

  return (
    <>
      <h3>Other programs</h3>
      <div className="place-line">
        <input
          aria-label="A name for a new token"
          value={name}
          maxLength={120}
          placeholder="a name, e.g. my Shortcut"
          onChange={(event) => setName(event.target.value)}
        />
        <button type="button" className="chip" disabled={!name.trim()} onClick={() => void make()}>
          make a token
        </button>
      </div>
      {/* Room is kept for what is said. */}
      <p className="quiet said-line" role="status">
        {said}
      </p>
      {made && (
        <p className="token-made">
          This is shown once. Copy it into the program now:{" "}
          <code aria-label="The new token">{made}</code>
        </p>
      )}
      {tokens && tokens.length > 0 && (
        <ul className="deck" aria-label="API tokens">
          {tokens.map((token) => (
            <li key={token.id}>
              <span>
                {token.name}{" "}
                <span className="quiet">
                  ({token.hint}…
                  {token.last_used_at
                    ? `, last used ${token.last_used_at.slice(0, 10)}`
                    : ", never used"}
                  )
                </span>
              </span>
              <button
                type="button"
                className="chip"
                aria-label={`Revoke: ${token.name}`}
                onClick={() => void revoke(token.id)}
              >
                revoke
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="quiet">
        A token lets a program write and read your journal through the API, as the iOS Shortcut
        does. Revoke one and it stops at once.
      </p>
    </>
  );
}

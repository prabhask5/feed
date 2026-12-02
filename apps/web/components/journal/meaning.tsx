"use client";

// Meaning (spec 14), in Settings: off until the owner asks. On, the server reads every
// thought with a small model of its own and nothing leaves it; this shows how far the reading
// has come. Where the server has no model (the lite image) or the database no pgvector, it
// says so and offers nothing.
import { useEffect, useRef, useState } from "react";
import type { MeaningStatus } from "@feed/shared/api";
import { journal, kick } from "@/lib/client/journal";

async function asOwner(path: string, method = "GET"): Promise<Response | undefined> {
  try {
    const session = await fetch("/api/v1/auth/session", { cache: "no-store" });
    if (!session.ok) return undefined;
    const { access_token } = (await session.json()) as { access_token: string };
    return await fetch(`/api/v1${path}`, {
      method,
      headers: { Authorization: `Bearer ${access_token}` },
      cache: "no-store",
    });
  } catch {
    return undefined;
  }
}

export function Meaning() {
  const [on, setOn] = useState<boolean>();
  const [status, setStatus] = useState<MeaningStatus | null>();
  const wanted = useRef(true);
  useEffect(() => {
    wanted.current = true;
    void journal()
      .then((store) => store.settings())
      .then((settings) => wanted.current && setOn(settings.meaning));
    return () => {
      wanted.current = false;
    };
  }, []);
  // How the server stands, asked now and every few seconds while there is reading to be done.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ask = async () => {
      const answer = await asOwner("/meaning");
      if (!wanted.current) return;
      const now = answer?.ok ? ((await answer.json()) as MeaningStatus) : null;
      setStatus(now);
      if (!now || !on || !now.available) return;
      // The switch may not have reached the server yet; and what is not read is read now.
      if (!now.on || now.embedded < now.thoughts) {
        if (now.on) void asOwner("/meaning/read", "POST");
        timer = setTimeout(() => void ask(), 3000);
      }
    };
    if (on !== undefined) void ask();
    return () => clearTimeout(timer);
  }, [on]);
  const turn = async () => {
    const next = !on;
    setOn(next);
    await (await journal()).setSettings({ meaning: next });
    kick();
  };
  const unavailable = status && !status.available;

  return (
    <>
      <h3>Meaning</h3>
      <div className="setting">
        <button
          type="button"
          className="chip"
          aria-pressed={on ?? false}
          disabled={on === undefined || unavailable === true}
          onClick={() => void turn()}
        >
          {on ? "finding by meaning is on" : "find thoughts by meaning"}
        </button>
      </div>
      {/* Room is kept for what is said. */}
      <p className="quiet said-line meaning-said" role="status">
        {status === undefined
          ? ""
          : status === null
            ? "The server cannot be asked just now."
            : !status.available
              ? status.reason === "no-model"
                ? "Not available on this server: it has no embedding model (the lite image)."
                : "Not available: the database has no pgvector."
              : on
                ? status.embedded >= status.thoughts
                  ? `All ${status.thoughts.toLocaleString("en")} thoughts have been read.`
                  : `${status.embedded.toLocaleString("en")} of ${status.thoughts.toLocaleString("en")} thoughts read…`
                : ""}
      </p>
      <p className="quiet">
        Your server reads each thought with a small model of its own, so that thoughts can be found
        by what they are about and not only by their words. Nothing is sent anywhere, and no
        language model reads or writes anything.
      </p>
    </>
  );
}

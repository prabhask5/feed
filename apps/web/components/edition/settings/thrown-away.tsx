"use client";

// What was thrown away (spec 07): kept for thirty days, to be brought back or deleted for good.
import { useEffect, useState } from "react";
import { type ThoughtRow } from "@feed/local";
import { longDate } from "@feed/shared/edition/words";
import { journal, kick } from "@/lib/client/journal";
import { settle } from "@/lib/edition/settle";
import { useAsk } from "../ask";

const DAY = 86_400_000;
const left = (iso: string) => Math.max(1, 30 - Math.floor((Date.now() - Date.parse(iso)) / DAY));

export function ThrownAway() {
  const [rows, setRows] = useState<ThoughtRow[]>();
  const [asking, ask] = useAsk();
  useEffect(() => {
    let wanted = true;
    let stop: (() => void) | undefined;
    void journal().then((store) => {
      let there = false;
      const read = () =>
        void store.trash().then((found) => {
          if (!wanted) return;
          if (there) settle("page", () => setRows(found));
          else setRows(found);
          there = true;
        });
      stop = store.onChange(read);
      read();
    });
    return () => {
      wanted = false;
      stop?.();
    };
  }, []);
  const act = async (what: "restoreThought" | "purgeThought", id: string) => {
    await (await journal())[what](id);
    kick();
  };
  const purge = async (id: string) => {
    const isSure = await ask({
      question: "Delete it for good?",
      about: "It is gone from every device and from your Supabase.",
      verb: "Delete it",
    });
    if (isSure) await act("purgeThought", id);
  };
  return (
    <>
      {asking}
      <p className="say" key={String(rows?.length === 0)}>
        {rows?.length === 0
          ? "Nothing here. What you throw away waits here for thirty days."
          : "Kept for thirty days, and then gone for good."}
      </p>
      <ul className="list" aria-label="Thrown away">
        {rows?.map((row) => (
          <li key={row.id} className="tall">
            <p className="story-text beginning">{row.body || "A drawing"}</p>
            <p className="byline">
              {longDate(row.local_date)}. {left(row.deleted_at as string)} days left
            </p>
            <div className="two-keys">
              <button
                type="button"
                className="small-key"
                onClick={() => void act("restoreThought", row.id)}
              >
                Bring back
              </button>
              <button type="button" className="small-key" onClick={() => void purge(row.id)}>
                Delete for good
              </button>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

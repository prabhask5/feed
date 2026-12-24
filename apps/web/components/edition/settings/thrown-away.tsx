"use client";

// What was thrown away (spec 07): kept for thirty days, to be brought back or deleted for good.
import { useEffect, useState } from "react";
import { type ThoughtRow } from "@feed/local";
import { longDate } from "@feed/shared/edition/words";
import { journal, kick } from "@/lib/client/journal";

const DAY = 86_400_000;
const left = (iso: string) => Math.max(1, 30 - Math.floor((Date.now() - Date.parse(iso)) / DAY));

export function ThrownAway() {
  const [rows, setRows] = useState<ThoughtRow[]>();
  /** The one that is about to go for good, once the owner has pressed twice. */
  const [sure, setSure] = useState<string>();
  useEffect(() => {
    let wanted = true;
    let stop: (() => void) | undefined;
    void journal().then((store) => {
      const read = () => void store.trash().then((found) => wanted && setRows(found));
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
    setSure(undefined);
    kick();
  };
  return (
    <>
      <p className="say">
        {rows?.length === 0
          ? "Nothing here. What you throw away waits here for thirty days."
          : "Kept for thirty days, and then gone for good."}
      </p>
      <ul className="list" aria-label="Thrown away">
        {rows?.map((row) => (
          <li key={row.id} className="tall">
            <p className="story-text">{row.body || "A drawing"}</p>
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
              <button
                type="button"
                className="small-key"
                onClick={() =>
                  sure === row.id ? void act("purgeThought", row.id) : setSure(row.id)
                }
              >
                {sure === row.id ? "Press again to delete" : "Delete for good"}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

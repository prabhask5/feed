"use client";

// The owner's places (spec 10): their own names for them, and what a place is allowed to know.
import { useEffect, useState } from "react";
import type { PlaceRow } from "@feed/local";
import { thoughts } from "@feed/shared/edition/words";
import { journal, kick } from "@/lib/client/journal";
import { settle } from "@/lib/edition/settle";
import { useAsk } from "../ask";
import { useSettings, Switch } from "../rows";

export function Places() {
  const [settings, change] = useSettings();
  const [places, setPlaces] = useState<(PlaceRow & { count: number })[]>();
  const [naming, setNaming] = useState<string>();
  const [asking, ask] = useAsk();
  useEffect(() => {
    let wanted = true;
    const stops: (() => void)[] = [];
    void journal().then((store) => {
      const read = async () => {
        const [all, counts] = await Promise.all([store.places(), store.placeCounts()]);
        if (!wanted) return;
        setPlaces(
          all
            .map((place) => ({ ...place, count: counts.get(place.id) ?? 0 }))
            .filter((place) => place.count > 0)
            .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
        );
      };
      if (!wanted) return;
      stops.push(
        store.onPlaces(() => void read()),
        store.onChange(() => void read()),
      );
      void read();
    });
    return () => {
      wanted = false;
      for (const stop of stops) stop();
    };
  }, []);
  const rename = async (id: string, name: string) => {
    settle("page", () => setNaming(undefined));
    if (!name.trim()) return;
    await (await journal()).renamePlace(id, name.trim());
    kick();
  };
  const forget = async ({ id, name }: PlaceRow) => {
    const isSure = await ask({
      question: `Forget where ${name} is?`,
      about: "Its name stays. A new thought written there no longer gets it by itself.",
      verb: "Forget it",
    });
    if (!isSure) return;
    settle("page", () => setNaming(undefined));
    await (await journal()).clearPlace(id);
    kick();
  };
  return (
    <>
      {asking}
      <p className="say">
        Call one Home, and everything written there says so. A thought written near a place of yours
        gets its name by itself.
      </p>
      <Switch
        name="Closer names"
        about="Your server asks OpenStreetMap for the neighbourhood, with the place rounded to a hundred metres or so."
        on={settings?.place_refine}
        onSwitch={(place_refine) => void change({ place_refine })}
      />
      <ul className="list" aria-label="Places">
        {places?.map((place) =>
          naming === place.id ? (
            <li key={place.id} className="tall">
              <form
                className="one-line"
                onSubmit={(event) => {
                  event.preventDefault();
                  void rename(place.id, String(new FormData(event.currentTarget).get("name")));
                }}
              >
                <input
                  name="name"
                  aria-label={`A name for ${place.name}`}
                  defaultValue={place.name}
                  maxLength={120}
                  autoFocus
                />
                <button type="submit" className="small-key">
                  Keep
                </button>
              </form>
              {place.lat !== null && (
                <button type="button" className="small-key" onClick={() => void forget(place)}>
                  Forget where it is
                </button>
              )}
            </li>
          ) : (
            <li key={place.id}>
              <span>
                {place.name}
                <small>{thoughts(place.count)}</small>
              </span>
              <button
                type="button"
                className="small-key"
                aria-label={`Rename: ${place.name}`}
                onClick={() => settle("page", () => setNaming(place.id))}
              >
                Rename
              </button>
            </li>
          ),
        )}
      </ul>
      {places?.length === 0 && (
        <p className="note">
          None so far. Switch on “Say where I am”, and they come by themselves.
        </p>
      )}
    </>
  );
}

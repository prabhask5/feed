"use client";

// The place that will be stamped (spec 10), beside the Stamp. Pressed, it goes through the
// owner's other places nearby, one at a press, then "no place", then back to where the
// device is. Fetched when there is a place to show: it is not on the way to the cursor.
import { useEffect, useState } from "react";
import { journal } from "@/lib/client/journal";
import { whereNow } from "@/lib/client/where";

/** What the owner has chosen for the thought being written. */
export interface Picked {
  /** No place at all on this thought. */
  none: boolean;
  /** One of the owner's places nearby, in place of where the device says it is. */
  place?: { id: string; name: string };
}

export default function PlaceChip({
  where,
  onPick,
}: {
  /** Where the device is, by name. */
  where: string;
  onPick: (picked: Picked) => void;
}) {
  const [nearby, setNearby] = useState<{ id: string; name: string }[]>([]);
  /** 0: where the device is; then each place nearby; and last, none. */
  const [choice, setChoice] = useState(0);
  useEffect(() => {
    let wanted = true;
    const now = whereNow();
    if (!now) return;
    void Promise.all([journal(), import("@feed/local/places")])
      .then(([store, places]) => places.otherPlacesNear(store, now.lat, now.lng))
      .then((near) => wanted && setNearby(near.map(({ id, name }) => ({ id, name }))));
    return () => {
      wanted = false;
    };
  }, [where]);
  const none = choice > nearby.length;
  const place = choice > 0 ? nearby[choice - 1] : undefined;
  useEffect(() => onPick({ none, place }), [onPick, none, place]);
  return (
    <button
      key={choice}
      type="button"
      className="chip place-chip"
      aria-pressed={!none}
      aria-label={
        (none ? "No place on this thought. " : `At ${place?.name ?? where}. `) +
        (none
          ? `Stamp it at ${where}`
          : choice < nearby.length
            ? `Stamp it at ${nearby[choice]?.name} instead`
            : "Leave the place off this thought")
      }
      onClick={() => setChoice((now) => (now > nearby.length ? 0 : now + 1))}
    >
      {none ? "no place" : (place?.name ?? where)}
    </button>
  );
}

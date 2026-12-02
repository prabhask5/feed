"use client";

// Words shared or pasted into Feed from outside it (spec 13): `/new?text=…` is the journal's
// page with those words in the composer, not yet stamped. The words never leave the device
// on the way: the address is read here, and the journal is opened with them.
import { useEffect } from "react";

export function NewThought() {
  useEffect(() => {
    const asked = new URLSearchParams(location.search);
    const text = asked.get("text") ?? "";
    // `card`: a nudge was tapped, and the blank page comes with a card from the deck.
    location.replace(
      text ? `/?text=${encodeURIComponent(text)}` : asked.has("card") ? "/?card=1" : "/",
    );
  }, []);
  return null;
}

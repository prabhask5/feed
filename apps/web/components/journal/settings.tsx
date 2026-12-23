"use client";

// Settings (spec 10, so far): whether a thought is stamped with where it was written. Off
// until the owner switches it on, here, from a button: the only moment the browser may ask
// for its permission.
import { useEffect, useRef, useState, lazy, Suspense } from "react";
import type { PromptRow } from "@feed/local";
import { journal, kick } from "@/lib/client/journal";
import { allowedHere, switchPlaceOff, switchPlaceOn } from "@/lib/client/where";

const Nudges = lazy(() => import("./nudges").then((m) => ({ default: m.Nudges })));
const Tokens = lazy(() => import("./tokens").then((m) => ({ default: m.Tokens })));
const Meaning = lazy(() => import("./meaning").then((m) => ({ default: m.Meaning })));
const Security = lazy(() => import("./security").then((m) => ({ default: m.Security })));
const Archive = lazy(() => import("./archive").then((m) => ({ default: m.Archive })));

export function Settings({
  onClose,
  onTrash,
  onSignOut,
}: {
  onClose: () => void;
  /** The trash and signing out, which the journal's page holds. */
  onTrash?: () => void;
  onSignOut?: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  /** Place is on in the owner's settings; and this device has been allowed to say where it is. */
  const [place, setPlace] = useState<boolean>();
  /** What the server may ask of somebody else, each off until switched on. */
  const [outside, setOutside] = useState({ place_refine: false, weather: false });
  const [here, setHere] = useState(false);
  const [asking, setAsking] = useState(false);
  /** The prompt deck (spec 13): how often a card is shown, every card, and those retired. */
  const [mode, setMode] = useState<"off" | "sometimes" | "always">("off");
  const [deck, setDeck] = useState<PromptRow[]>([]);
  const [retired, setRetired] = useState<string[]>([]);
  const [own, setOwn] = useState("");
  const [deckOpen, setDeckOpen] = useState(false);
  const [said, setSaid] = useState("");

  useEffect(() => {
    let wanted = true;
    let stop: (() => void) | undefined;
    void journal().then((store) => {
      const read = () =>
        void store.settings().then((now) => {
          if (!wanted) return;
          setPlace(now.place);
          setOutside({ place_refine: now.place_refine, weather: now.weather });
          setMode(now.prompts);
          setRetired(now.retired_prompts);
          void store.prompts().then((cards) => wanted && setDeck(cards));
        });
      stop = store.onChange(read);
      read();
    });
    setHere(allowedHere());
    const sheet = dialog.current;
    if (sheet && !sheet.open) sheet.showModal();
    return () => {
      wanted = false;
      stop?.();
    };
  }, []);

  const on = place === true && here;
  const toggle = async () => {
    setSaid("");
    if (on) {
      await switchPlaceOff();
      return setPlace(false);
    }
    setAsking(true);
    const allowed = await switchPlaceOn();
    setAsking(false);
    if (!allowed)
      return setSaid("This device would not say where it is. Its settings may need to allow it.");
    setPlace(true);
    setHere(true);
  };

  const flip = async (key: "place_refine" | "weather") => {
    const next = !outside[key];
    setOutside((now) => ({ ...now, [key]: next }));
    await (await journal()).setSettings({ [key]: next });
    kick();
  };

  const save = async (
    changes: Parameters<Awaited<ReturnType<typeof journal>>["setSettings"]>[0],
  ) => {
    await (await journal()).setSettings(changes);
    kick();
  };
  const retire = (id: string) => {
    const next = retired.includes(id) ? retired.filter((each) => each !== id) : [...retired, id];
    setRetired(next);
    void save({ retired_prompts: next });
  };
  const add = async () => {
    if (!own.trim()) return;
    const store = await journal();
    await store.createPrompt(own);
    // The deck as the device now has it (reading it here, and not adding to what is shown:
    // the store has said it changed, and what is shown may already have the card).
    setDeck(await store.prompts());
    setOwn("");
    kick();
  };
  // The owner's own cards first, then the deck's, each by the alphabet.
  const cards = !deckOpen
    ? []
    : [...deck].sort(
        (a, b) => Number(a.is_builtin) - Number(b.is_builtin) || a.text.localeCompare(b.text, "en"),
      );

  return (
    <dialog
      ref={dialog}
      className="sheet stock stock-plain settings"
      aria-label="Settings"
      onClose={onClose}
      onCancel={onClose}
    >
      <h2>Settings</h2>
      <div className="setting">
        <span aria-hidden="true">Stamp where I am</span>
        <button
          type="button"
          role="switch"
          className="chip"
          aria-checked={on}
          // Named by a label of its own: Firefox crashes on `aria-labelledby` here (ARCHITECTURE.md § Outside programs).
          aria-label="Stamp where I am"
          disabled={place === undefined || asking}
          onClick={() => void toggle()}
        >
          {asking ? "asking…" : on ? "on" : "off"}
        </button>
      </div>
      <p className="quiet">
        {place && !here
          ? "On, on your other devices. Switch it on here to let this one say where it is."
          : "A thought is stamped with the nearest town, worked out on this device. Where you are is kept in your journal and sent nowhere else."}
      </p>
      <p className="sheet-said" role="alert">
        {said}
      </p>
      {(["place_refine", "weather"] as const).map((key) => (
        <div key={key}>
          <div className="setting">
            <span aria-hidden="true">{key === "weather" ? "Weather" : "Neighbourhood names"}</span>
            <button
              type="button"
              role="switch"
              className="chip"
              aria-checked={outside[key]}
              aria-label={key === "weather" ? "Weather" : "Neighbourhood names"}
              disabled={place === undefined}
              onClick={() => void flip(key)}
            >
              {outside[key] ? "on" : "off"}
            </button>
          </div>
          <p className="quiet">
            {key === "weather"
              ? "Your server asks Open-Meteo for the weather where a thought was written. It sends the coordinates, rounded to about 11 km, and the date. Nothing you wrote."
              : "Your server asks a geocoder (OpenStreetMap's Nominatim, unless you set another) for a closer name than the nearest town. It sends the coordinates of a place, rounded to about 110 m. Nothing you wrote."}
          </p>
        </div>
      ))}
      <h3>Prompt cards</h3>
      <div className="setting" role="group" aria-label="How often a card is shown">
        {(["off", "sometimes", "always"] as const).map((each) => (
          <button
            key={each}
            type="button"
            className="chip"
            aria-pressed={mode === each}
            onClick={() => {
              setMode(each);
              void save({ prompts: each });
            }}
          >
            {each}
          </button>
        ))}
      </div>
      <p className="quiet">
        A question above the blank page, from a deck of two hundred and your own. Tap it for
        another; a thought written under one keeps it.
      </p>
      <div className="place-line">
        <input
          aria-label="A card of your own"
          value={own}
          maxLength={300}
          placeholder="a card of your own"
          onChange={(event) => setOwn(event.target.value)}
        />
        <button type="button" className="chip" disabled={!own.trim()} onClick={() => void add()}>
          add it
        </button>
      </div>
      {/* The two hundred cards are drawn only when the list is opened. */}
      <details onToggle={(event) => setDeckOpen(event.currentTarget.open)}>
        <summary>{`The deck: ${deck.length} cards, ${retired.filter((id) => deck.some((card) => card.id === id)).length} retired`}</summary>
        {deckOpen && (
          <ul className="deck">
            {cards.map((card) => (
              <li key={card.id} data-retired={retired.includes(card.id)}>
                <span>{card.text}</span>
                <button
                  type="button"
                  className="chip"
                  aria-label={`${retired.includes(card.id) ? "Bring back" : "Retire"}: ${card.text}`}
                  onClick={() => retire(card.id)}
                >
                  {retired.includes(card.id) ? "bring back" : "retire"}
                </button>
              </li>
            ))}
          </ul>
        )}
      </details>
      <Suspense fallback={null}>
        <Security />
        <Nudges />
        <Meaning />
        <Archive />
        <Tokens />
      </Suspense>
      {(onTrash || onSignOut) && (
        <>
          <h3>This journal</h3>
          <div className="rows">
            {onTrash && (
              <button type="button" className="row" onClick={onTrash}>
                trash
              </button>
            )}
            {onSignOut && (
              <button type="button" className="row danger" onClick={onSignOut}>
                sign out
              </button>
            )}
          </div>
        </>
      )}
      <p className="quiet">
        Place names are from <a href="https://www.geonames.org/">GeoNames</a>, CC BY 4.0.
      </p>
      <p className="sheet-keys">
        <button type="button" className="chip" onClick={onClose}>
          close
        </button>
      </p>
    </dialog>
  );
}

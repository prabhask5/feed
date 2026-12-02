"use client";

// Settings (spec 10, so far): whether a thought is stamped with where it was written. Off
// until the owner switches it on, here, from a button: the only moment the browser may ask
// for its permission.
import { useEffect, useRef, useState } from "react";
import { journal, kick } from "@/lib/client/journal";
import { allowedHere, switchPlaceOff, switchPlaceOn } from "@/lib/client/where";

export function Settings({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  /** Place is on in the owner's settings; and this device has been allowed to say where it is. */
  const [place, setPlace] = useState<boolean>();
  /** What the server may ask of somebody else, each off until switched on. */
  const [outside, setOutside] = useState({ place_refine: false, weather: false });
  const [here, setHere] = useState(false);
  const [asking, setAsking] = useState(false);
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
          // Named by a label of its own: Firefox crashes on `aria-labelledby` here (CLAUDE.md §5).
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

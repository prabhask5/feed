"use client";

// The rows of the settings (spec 23). Setting up has two of the same.
import {
  type ReactNode,
  type SelectHTMLAttributes,
  useEffect,
  useState,
  useSyncExternalStore,
} from "react";
import type { Settings } from "@feed/local";
import { journal, kick } from "@/lib/client/journal";
import { allowedHere, switchPlaceOff, switchPlaceOn } from "@/lib/client/where";
import { Icon } from "./parts";

export function Switch({
  name,
  about,
  on,
  waiting,
  onSwitch,
}: {
  name: string;
  about: ReactNode;
  /** Not known until the settings have been read. */
  on?: boolean;
  waiting?: boolean;
  onSwitch: (on: boolean) => void;
}) {
  return (
    <label className="row" data-waits={waiting ? "" : undefined}>
      <span>
        {name}
        <small>{about}</small>
      </span>
      <input
        type="checkbox"
        role="switch"
        className="switch"
        // Named by a label of its own: Firefox crashes on `aria-labelledby` here (ARCHITECTURE.md § Outside programs).
        aria-label={name}
        checked={on ?? false}
        disabled={on === undefined || waiting}
        onChange={(event) => onSwitch(event.target.checked)}
      />
    </label>
  );
}

export const Row = ({
  name,
  about,
  onPress,
}: {
  name: string;
  about: string;
  onPress: () => void;
}) => (
  <button type="button" className="row" onClick={onPress}>
    <span>
      {name}
      <small>{about}</small>
    </span>
    <Icon name="on" />
  </button>
);

/** One of a few, from a list of them. */
export const Choice = (props: SelectHTMLAttributes<HTMLSelectElement>) => (
  <span className="choice">
    <select {...props} />
    <Icon name="down" />
  </span>
);

/** The owner's settings as the device has them, and a way to change them. */
export function useSettings(): [
  Settings | undefined,
  (changes: Partial<Settings>) => Promise<void>,
] {
  const [settings, setSettings] = useState<Settings>();
  useEffect(() => {
    let wanted = true;
    let stop: (() => void) | undefined;
    void journal().then((store) => {
      const read = () => void store.settings().then((now) => wanted && setSettings(now));
      stop = store.onChange(read);
      read();
    });
    return () => {
      wanted = false;
      stop?.();
    };
  }, []);
  return [
    settings,
    async (changes) => {
      setSettings((now) => now && { ...now, ...changes });
      await (await journal()).setSettings(changes);
      kick();
    },
  ];
}

/** Whether a thought gets a place. The only moment a browser may ask for its permission is here. */
/** What this is called to the owner: a computer is not a phone. */
export const useKindOfDevice = () =>
  useSyncExternalStore(
    () => () => undefined,
    () => (matchMedia("(min-width: 900px)").matches ? "device" : "phone"),
    () => "phone",
  );

export function PlaceSwitch() {
  const kind = useKindOfDevice();
  const [settings] = useSettings();
  const [here, setHere] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [refused, setRefused] = useState(false);
  useEffect(() => setHere(allowedHere()), []);
  const elsewhere = settings?.place === true && !here && !waiting;
  return (
    <Switch
      name="Say where I am"
      about={
        refused
          ? "This device would not say. Its own settings may need to allow it."
          : elsewhere
            ? "On, on your other devices. Switch it on here for this one."
            : `Each thought gets a place name, worked out on your ${kind}.`
      }
      on={settings && settings.place && here}
      waiting={waiting}
      onSwitch={(on) => {
        setRefused(false);
        if (!on) return void switchPlaceOff();
        setWaiting(true);
        void switchPlaceOn().then((allowed) => {
          setWaiting(false);
          setHere(allowed);
          setRefused(!allowed);
        });
      }}
    />
  );
}

export function WeatherSwitch() {
  const [settings, change] = useSettings();
  return (
    <Switch
      name="Note the weather"
      about="Your server asks for it, with a rounded location."
      on={settings?.weather}
      onSwitch={(weather) => void change({ weather })}
    />
  );
}

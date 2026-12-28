"use client";

// Settings (spec 23): one list, and a page of its own for what needs more than a switch.
import { memo, useEffect, useState } from "react";
import type { ApiToken, Device } from "@feed/shared/api";
import { weekday } from "@feed/shared/edition/words";
import { demoMode, isDemo } from "@/lib/client/demo";
import { DEFAULT_AFTER_S, updateLock } from "@/lib/client/lock";
import type { SettingsPage } from "@/lib/edition/address";
import { VERSION } from "@/lib/version";
import { Icon, Sheet, TextKey } from "./parts";
import { PlaceSwitch, Row, Switch, useKindOfDevice, useSettings, WeatherSwitch } from "./rows";
import { readDevices } from "./settings/devices";
import { PAGES, type PageProps } from "./settings/pages";
import { readTokens } from "./settings/tokens";

const AFTER: Record<number, string> = {
  0: "at once",
  60: "after a minute away",
  300: "after five minutes away",
  3600: "after an hour away",
};

/** "This phone and one computer", or how many there are. */
function devicesInWords(devices: Device[]): string {
  const others = devices.filter((device) => !device.current).length;
  return others === 0
    ? "Only this one"
    : `This one and ${others === 1 ? "one other" : `${others} others`}`;
}

const tokensInWords = (many: number) => (many === 0 ? "None yet" : `${many} in use`);

export const SettingsSheet = memo(function SettingsSheet({
  today,
  night,
  onNight,
  onClose,
  onPage,
}: {
  today: string;
  night: boolean;
  onNight: (night: boolean) => void;
  onClose: () => void;
  onPage: (page: SettingsPage) => void;
}) {
  const kind = useKindOfDevice();
  const [settings, change] = useSettings();
  const [devices, setDevices] = useState<Device[]>();
  const [tokens, setTokens] = useState<ApiToken[]>();
  useEffect(() => {
    let wanted = true;
    void readDevices().then((found) => found && wanted && setDevices(found));
    void readTokens().then((found) => found && wanted && setTokens(found));
    return () => {
      wanted = false;
    };
  }, []);
  const after = settings?.lock_after_s;
  return (
    <Sheet name="settings" label="Settings" paper={weekday(today)}>
      <div className="top">
        <TextKey onClick={onClose}>
          <Icon name="back" />
          Papers
        </TextKey>
      </div>
      <h2 className="title">Settings</h2>
      <Switch
        name="Night edition"
        about={`Dark paper. Follows your ${kind} unless you change it.`}
        on={night}
        onSwitch={onNight}
      />
      <PlaceSwitch />
      <WeatherSwitch />
      <Switch
        name="Lock"
        about={`Asks for your passcode ${AFTER[after ?? DEFAULT_AFTER_S] ?? AFTER[DEFAULT_AFTER_S]}.`}
        on={settings && after !== null}
        onSwitch={(on) => {
          const lock_after_s = on ? DEFAULT_AFTER_S : null;
          updateLock({ after: lock_after_s });
          void change({ lock_after_s });
        }}
      />
      <Row
        name="Passcode"
        about="Change it, passkeys, and how soon it asks"
        onPress={() => onPage("passcode")}
      />
      <Row
        name="Devices"
        about={devices ? devicesInWords(devices) : "Where you are signed in"}
        onPress={() => onPage("devices")}
      />
      <Row
        name="API tokens"
        about={tokens ? tokensInWords(tokens.length) : "For your iPhone app or a script"}
        onPress={() => onPage("api-tokens")}
      />
      <Row
        name="Connection"
        about="Your Supabase, and what goes over the wire"
        onPress={() => onPage("connection")}
      />
      <Row
        name="Bring in and take out"
        about="Export everything as plain files"
        onPress={() => onPage("bring-in-and-take-out")}
      />
      <Row
        name="Write from anywhere"
        about="Shortcut and Action button"
        onPress={() => onPage("write-from-anywhere")}
      />
      <Row name="Thrown away" about="Kept for thirty days" onPress={() => onPage("thrown-away")} />
      <Row name="Places" about="Your own names for them" onPress={() => onPage("places")} />
      {demoMode() !== "only" && (
        <div className="row">
          <span>
            Demo mode
            <small>Invented things, to show somebody.</small>
          </span>
          <button
            type="button"
            className="small-key"
            aria-label={isDemo() ? "Leave the demo" : "Open the demo"}
            onClick={() =>
              void import("@/lib/demo/door").then(({ enterDemo, exitDemo }) =>
                (isDemo() ? exitDemo : enterDemo)(),
              )
            }
          >
            {isDemo() ? "Leave" : "Open"}
          </button>
        </div>
      )}
      <Row name="About" about={`Version ${VERSION}, API`} onPress={() => onPage("about")} />
    </Sheet>
  );
});

const TITLES: Record<SettingsPage, string> = {
  devices: "Devices",
  "api-tokens": "API tokens",
  connection: "Connection",
  "write-from-anywhere": "Write from anywhere",
  "bring-in-and-take-out": "Bring in and take out",
  "thrown-away": "Thrown away",
  places: "Places",
  passcode: "Passcode",
  "new-passcode": "Change the passcode",
  about: "About",
};

/** One of the pages behind the settings. */
export function SettingsPageSheet({
  page,
  today,
  ...hands
}: PageProps & {
  page: SettingsPage;
  today: string;
}) {
  const Page = PAGES[page];
  // The one page that is behind another. What it asks for is its title.
  const deeper = page === "new-passcode";
  return (
    <Sheet name="page" label={TITLES[page]} paper={weekday(today)}>
      <div className="top">
        <TextKey onClick={hands.onLeave}>
          <Icon name="back" />
          {deeper ? TITLES.passcode : "Settings"}
        </TextKey>
      </div>
      {!deeper && <h2 className="title">{TITLES[page]}</h2>}
      <Page key={page} {...hands} />
    </Sheet>
  );
}

"use client";

// Settings (spec 23): one list, and a page of its own for what needs more than a switch.
import { memo, useEffect, useState } from "react";
import type { Device } from "@feed/shared/api";
import { weekday } from "@feed/shared/edition/words";
import { DEFAULT_AFTER_S, updateLock } from "@/lib/client/lock";
import type { SettingsPage } from "@/lib/edition/address";
import { Icon, Sheet, TextKey } from "./parts";
import { PlaceSwitch, Row, Switch, useSettings, WeatherSwitch } from "./rows";
import { readDevices } from "./settings/devices";
import { PAGES, type PageProps } from "./settings/pages";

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

export const SettingsSheet = memo(function SettingsSheet({
  today,
  night,
  demo,
  onNight,
  onClose,
  onPage,
}: {
  today: string;
  night: boolean;
  /** The demo has no server and nobody to sign out. */
  demo: boolean;
  onNight: (night: boolean) => void;
  onClose: () => void;
  onPage: (page: SettingsPage) => void;
}) {
  const [settings, change] = useSettings();
  const [devices, setDevices] = useState<Device[]>();
  useEffect(() => {
    if (demo) return;
    let wanted = true;
    void readDevices().then((found) => found && wanted && setDevices(found));
    return () => {
      wanted = false;
    };
  }, [demo]);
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
        about="Dark paper. Follows your phone unless you change it."
        on={night}
        onSwitch={onNight}
      />
      <PlaceSwitch />
      <WeatherSwitch />
      {!demo && (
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
      )}
      {!demo && (
        <>
          <Row
            name="Passcode"
            about="Change it, and how soon it is asked for"
            onPress={() => onPage("passcode")}
          />
          <Row
            name="Devices"
            about={devices ? devicesInWords(devices) : "Where you are signed in"}
            onPress={() => onPage("devices")}
          />
          <Row
            name="Write from anywhere"
            about="Shortcut, Action button and API tokens"
            onPress={() => onPage("write-from-anywhere")}
          />
        </>
      )}
      <Row
        name="Bring in and take out"
        about="Export everything as plain files"
        onPress={() => onPage("bring-in-and-take-out")}
      />
      <Row name="Thrown away" about="Kept for thirty days" onPress={() => onPage("thrown-away")} />
      <Row name="Places" about="Your own names for them" onPress={() => onPage("places")} />
      <p className="note">
        Place names are from <a href="https://www.geonames.org/">GeoNames</a>, CC BY 4.0.
      </p>
    </Sheet>
  );
});

const TITLES: Record<SettingsPage, string> = {
  devices: "Devices",
  "write-from-anywhere": "Write from anywhere",
  "bring-in-and-take-out": "Bring in and take out",
  "thrown-away": "Thrown away",
  places: "Places",
  passcode: "Passcode",
  "new-passcode": "Change the passcode",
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

"use client";

// The pages behind the settings (spec 23).
import type { ComponentType } from "react";
import type { SettingsPage } from "@/lib/edition/address";
import { About } from "./about";
import { Anywhere } from "./anywhere";
import { Archive } from "./archive";
import { Connection } from "./connection";
import { Devices } from "./devices";
import { NewPasscode } from "./new-passcode";
import { Passcodes } from "./passcode";
import { Places } from "./places";
import { ThrownAway } from "./thrown-away";
import { Tokens } from "./tokens";

export interface PageProps {
  /** Opens another of the pages. */
  onPage: (page: SettingsPage) => void;
  /** Goes back to the page this one was opened from. */
  onLeave: () => void;
  /** Says something on a slip. */
  onSay: (text: string) => void;
}

export const PAGES: Record<SettingsPage, ComponentType<PageProps>> = {
  devices: Devices,
  "api-tokens": Tokens,
  connection: Connection,
  "write-from-anywhere": Anywhere,
  "bring-in-and-take-out": Archive,
  "thrown-away": ThrownAway,
  places: Places,
  passcode: Passcodes,
  "new-passcode": NewPasscode,
  about: About,
};

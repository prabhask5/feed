"use client";

// The pages behind the settings (spec 23).
import type { ComponentType } from "react";
import type { SettingsPage } from "@/lib/edition/address";
import { Anywhere } from "./anywhere";
import { Archive } from "./archive";
import { Devices } from "./devices";
import { Passcodes } from "./passcode";
import { Places } from "./places";
import { ThrownAway } from "./thrown-away";

export const PAGES: Record<SettingsPage, ComponentType> = {
  devices: Devices,
  "write-from-anywhere": Anywhere,
  "bring-in-and-take-out": Archive,
  "thrown-away": ThrownAway,
  places: Places,
  passcode: Passcodes,
};

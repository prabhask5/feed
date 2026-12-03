"use client";

import type { ReactNode } from "react";

/** Asked of the journal's page, which holds the sheet. */
export const SETTINGS_EVENT = "feed:settings";

/** The bar's last tool. On the journal's page the sheet opens where the owner is; from any other page, the journal is opened with its settings. */
export function SettingsTab({ children }: { children: ReactNode }) {
  return (
    <button
      type="button"
      className="tab"
      aria-label="settings"
      onClick={() => {
        if (location.pathname === "/") window.dispatchEvent(new Event(SETTINGS_EVENT));
        else location.assign("/?settings=1");
      }}
    >
      {children}
    </button>
  );
}

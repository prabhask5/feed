"use client";

// The passcode and the lock (spec 05): how soon it is asked for, and the way to change it.
import { updateLock } from "@/lib/client/lock";
import { Choice, Row, useSettings } from "../rows";
import type { PageProps } from "./pages";

const AFTER: [string, string][] = [
  ["0", "At once"],
  ["60", "A minute"],
  ["300", "Five minutes"],
  ["3600", "An hour"],
  ["never", "Never"],
];

export function Passcodes({ onPage }: PageProps) {
  const [settings, change] = useSettings();
  return (
    <>
      <label className="row">
        <span>
          Ask for it after
          <small>How long Feed may be out of sight</small>
        </span>
        <Choice
          aria-label="Ask for it after"
          disabled={!settings}
          value={String(settings?.lock_after_s ?? "never")}
          onChange={(event) => {
            const lock_after_s = event.target.value === "never" ? null : Number(event.target.value);
            updateLock({ after: lock_after_s });
            void change({ lock_after_s });
          }}
        >
          {AFTER.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Choice>
      </label>
      <Row
        name="Change the passcode"
        about="On the same squares you open Feed with"
        onPress={() => onPage("new-passcode")}
      />
      <p className="say">
        The lock keeps your thoughts from other eyes on this device. It is not encryption.
      </p>
    </>
  );
}

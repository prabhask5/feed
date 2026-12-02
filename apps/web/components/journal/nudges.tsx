"use client";

// The day's nudge (spec 13), in Settings: off until the owner asks, from a button, on the
// device that is to be nudged. Asking is the only moment the notification permission is
// requested. The window and the days are settings like any other, and go with the journal.
import { useEffect, useState } from "react";
import type { Settings } from "@feed/local";
import { journal, kick } from "@/lib/client/journal";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const hour = (h: number) => `${((h + 11) % 12) + 1} ${h % 24 < 12 ? "am" : "pm"}`;
type Window = Pick<Settings, "nudges" | "nudge_from" | "nudge_to" | "nudge_days">;

/** The owner's session, for the few calls that are made as the owner. */
async function bearer(): Promise<Record<string, string> | undefined> {
  const session = await fetch("/api/v1/auth/session", { cache: "no-store" }).catch(() => undefined);
  if (!session?.ok) return undefined;
  const { access_token } = (await session.json()) as { access_token: string };
  return { Authorization: `Bearer ${access_token}`, "Content-Type": "application/json" };
}

/** Subscribes this device to the server's pushes. Resolves with why not, or nothing. */
async function subscribe(): Promise<string | undefined> {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window))
    return "This browser has no notifications. On an iPhone, add Feed to the Home Screen and ask from there.";
  if ((await Notification.requestPermission()) !== "granted")
    return "Notifications are not allowed for Feed on this device.";
  const headers = await bearer();
  if (!headers) return "The server cannot be reached. Try again with a network.";
  try {
    const { key } = (await (await fetch("/api/v1/push/key", { headers })).json()) as {
      key: string;
    };
    const registration = await navigator.serviceWorker.ready;
    const subscription =
      (await registration.pushManager.getSubscription()) ??
      (await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: key,
      }));
    const kept = await fetch("/api/v1/push/subscription", {
      method: "POST",
      headers,
      body: JSON.stringify(subscription.toJSON()),
    });
    if (!kept.ok) return "The server could not keep this device's subscription.";
  } catch {
    return "This device could not be subscribed.";
  }
  return undefined;
}

async function unsubscribe(): Promise<void> {
  try {
    const registration = await navigator.serviceWorker?.getRegistration();
    const subscription = await registration?.pushManager?.getSubscription();
    if (!subscription) return;
    const headers = await bearer();
    if (headers)
      await fetch("/api/v1/push/subscription", {
        method: "DELETE",
        headers,
        body: JSON.stringify({ endpoint: subscription.endpoint }),
      });
    await subscription.unsubscribe();
  } catch {
    // The setting is off either way: the server sends nothing.
  }
}

export function Nudges() {
  const [now, setNow] = useState<Window>();
  const [said, setSaid] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let wanted = true;
    void journal()
      .then((store) => store.settings())
      .then((settings) => wanted && setNow(settings));
    return () => {
      wanted = false;
    };
  }, []);
  const save = async (changes: Partial<Settings>) => {
    setNow((before) => (before ? { ...before, ...changes } : before));
    await (await journal()).setSettings(changes);
    kick();
  };
  const turn = async () => {
    if (!now) return;
    setBusy(true);
    setSaid("");
    if (now.nudges) {
      await save({ nudges: false });
      await unsubscribe();
    } else {
      const why = await subscribe();
      if (why) setSaid(why);
      // The window is read on this device's clock.
      else await save({ nudges: true, nudge_tz: Intl.DateTimeFormat().resolvedOptions().timeZone });
    }
    setBusy(false);
  };

  return (
    <>
      <h3>A daily nudge</h3>
      <div className="setting">
        <button
          type="button"
          className="chip"
          aria-pressed={now?.nudges ?? false}
          disabled={!now || busy}
          onClick={() => void turn()}
        >
          {now?.nudges ? "nudges are on" : "nudge me once a day"}
        </button>
      </div>
      {/* Room is kept for what is said, and for the window, so that nothing below moves. */}
      <p className="quiet said-line" role="status">
        {said}
      </p>
      {now?.nudges && (
        <div className="nudge-window">
          <label>
            from
            <select
              aria-label="Nudge from"
              value={now.nudge_from}
              onChange={(event) => void save({ nudge_from: Number(event.target.value) })}
            >
              {Array.from({ length: 24 }, (_, h) => h)
                .filter((h) => h < now.nudge_to)
                .map((h) => (
                  <option key={h} value={h}>
                    {hour(h)}
                  </option>
                ))}
            </select>
          </label>
          <label>
            to
            <select
              aria-label="Nudge to"
              value={now.nudge_to}
              onChange={(event) => void save({ nudge_to: Number(event.target.value) })}
            >
              {Array.from({ length: 24 }, (_, h) => h + 1)
                .filter((h) => h > now.nudge_from)
                .map((h) => (
                  <option key={h} value={h}>
                    {h === 24 ? "midnight" : hour(h)}
                  </option>
                ))}
            </select>
          </label>
          <span role="group" aria-label="Days to be nudged on">
            {DAYS.map((day, n) => (
              <button
                key={day}
                type="button"
                className="chip"
                aria-pressed={now.nudge_days.includes(n)}
                onClick={() =>
                  void save({
                    nudge_days: now.nudge_days.includes(n)
                      ? now.nudge_days.filter((each) => each !== n)
                      : [...now.nudge_days, n].sort(),
                  })
                }
              >
                {day}
              </button>
            ))}
          </span>
        </div>
      )}
      <p className="quiet">
        One notification a day, at a moment of its own inside the hours you choose. It says “A blank
        page is waiting.” and nothing else: no words of yours pass through a notification service.
      </p>
    </>
  );
}

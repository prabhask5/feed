"use client";

// What makes the page an app: the service worker, registered once the page is at rest, and
// two sticky notes, one when a new edition is waiting and one, in Safari on an iPhone, that
// says how to keep Feed on the Home Screen.
import { useEffect, useState } from "react";

const HINT_SEEN = "fd-install-hint";

export function Pwa() {
  const [note, setNote] = useState<"edition" | "install">();

  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    let wanted = true;
    const register = async () => {
      // With no network there is nothing to fetch the worker from; the next launch will.
      if (!navigator.onLine) return;
      const registration = await navigator.serviceWorker.register("/sw.js");
      const waiting = () => {
        // A worker that waits while another is in charge is the next edition.
        if (wanted && registration.waiting && navigator.serviceWorker.controller)
          setNote("edition");
      };
      waiting();
      registration.addEventListener("updatefound", () => {
        registration.installing?.addEventListener("statechange", waiting);
      });
    };
    const start = () => window.setTimeout(() => void register().catch(() => {}), 1500);
    if (document.readyState === "complete") start();
    else addEventListener("load", start, { once: true });
    return () => {
      wanted = false;
      removeEventListener("load", start);
    };
  }, []);

  useEffect(() => {
    const iOS =
      /iPhone|iPad|iPod/.test(navigator.userAgent) && !/CriOS|FxiOS/.test(navigator.userAgent);
    const installed =
      "standalone" in navigator && (navigator as { standalone?: boolean }).standalone === true;
    let seen = true;
    try {
      seen = localStorage.getItem(HINT_SEEN) !== null;
    } catch {
      // Storage that cannot be read: say nothing rather than say it every time.
    }
    if (iOS && !installed && !seen) setNote((now) => now ?? "install");
  }, []);

  if (!note) return null;
  const dismiss = () => {
    if (note === "install") {
      try {
        localStorage.setItem(HINT_SEEN, "1");
      } catch {
        // Then it may be shown again; nothing else depends on it.
      }
    }
    setNote(undefined);
  };
  return (
    <div className="sticky-note" role="status">
      <p>
        {note === "edition"
          ? "A fresh edition is ready. It will be here the next time you open Feed."
          : "To keep Feed as an app: Share, then Add to Home Screen."}
      </p>
      <button type="button" onClick={dismiss}>
        fine
      </button>
    </div>
  );
}

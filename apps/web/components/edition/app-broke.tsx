"use client";

// The app itself has broken, and not only one of its sheets: the page of a sheet that broke, on its
// own (spec 23).
import { useEffect } from "react";
import { todayHere } from "@/lib/edition/today";
import { Broke } from "./trouble";

export default function AppBroke({ error, reset }: { error: Error; reset: () => void }) {
  useEffect(() => {
    console.error(error);
    // (What was over the page before it is not any longer.)
    for (const each of ["arriving", "lock", "cover"]) delete document.documentElement.dataset[each];
  }, [error]);
  return (
    <div className="stage">
      <Broke name="broke" today={todayHere()} whole onAgain={reset} />
    </div>
  );
}

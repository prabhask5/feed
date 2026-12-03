"use client";

// The journal's almanac: the life, or the year named in the address (`/almanac?year=2025`).
import { lazy, Suspense, useEffect, useState } from "react";
import { journal } from "@/lib/client/journal";
import type { AlmanacSource } from "@/lib/client/almanac";
import { Almanac } from "./almanac";

const Themes = lazy(() => import("./themes").then((m) => ({ default: m.Themes })));
const SOURCE: AlmanacSource = { kind: "journal" };
const link = (year: number | null) => (year ? `/almanac?year=${year}` : "/almanac");
const toDay = (date: string) => {
  sessionStorage.setItem("fd-jump", date);
  location.assign("/");
};

export function JournalAlmanac() {
  // Which year is in the address, read once the page is there.
  const [year, setYear] = useState<number | null>();
  useEffect(() => {
    const asked = Number(new URLSearchParams(location.search).get("year"));
    setYear(Number.isInteger(asked) && asked > 0 ? asked : null);
  }, []);
  const [meaning, setMeaning] = useState(false);
  useEffect(() => {
    void journal()
      .then((store) => store.settings())
      .then((settings) => setMeaning(settings.meaning));
  }, []);
  if (year === undefined) return null;
  return (
    <>
      {year && (
        <p className="search-back">
          <a className="chip back" href="/almanac">
            Almanac
          </a>
          <a className="chip" href={`/almanac/${year}/print`}>
            print this year
          </a>
        </p>
      )}
      <Almanac source={SOURCE} year={year ?? undefined} link={link} toDay={toDay} />
      {/* With meaning on, the life has its themes: below everything, since they come from a worker. */}
      {year === null && meaning && (
        <Suspense fallback={null}>
          <Themes />
        </Suspense>
      )}
    </>
  );
}

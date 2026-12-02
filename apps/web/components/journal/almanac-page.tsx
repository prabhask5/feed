"use client";

// The journal's almanac: the life, or the year named in the address (`/almanac?year=2025`).
import { useEffect, useState } from "react";
import type { AlmanacSource } from "@/lib/client/almanac";
import { Almanac } from "./almanac";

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
  if (year === undefined) return null;
  return (
    <>
      <p className="search-back">
        <a className="chip" href="/">
          back to the journal
        </a>
        {year && (
          <a className="chip" href={`/almanac/${year}/print`}>
            print this year
          </a>
        )}
      </p>
      <Almanac source={SOURCE} year={year ?? undefined} link={link} toDay={toDay} />
    </>
  );
}

"use client";

// The almanac as it is built, on the demo's invented ten years: the life, and last year's book.
import { useMemo } from "react";
import { Almanac } from "@/components/journal/almanac";
import type { AlmanacSource } from "@/lib/client/almanac";
import { today } from "@/lib/demo/archive";

const link = (year: number | null) => (year ? "/design/yearbook" : "/design/life");

export function AlmanacSpecimen({ book }: { book: boolean }) {
  const end = today();
  const source = useMemo<AlmanacSource>(() => ({ kind: "demo", archive: "demo", end }), [end]);
  return (
    <Almanac source={source} year={book ? Number(end.slice(0, 4)) - 1 : undefined} link={link} />
  );
}

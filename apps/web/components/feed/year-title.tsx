"use client";

import { useEffect, useState } from "react";
import { Doodle, Numerals } from "@/components/paper/ink";
import { type YearFacts } from "@/lib/feed/protocol";
import { count } from "@/lib/demo/words";
import { LOOK } from "@/lib/look";
import { StampMark } from "./thought";

const firstWords = (text: string) => {
  const line = text.split("\n")[0] ?? "";
  return line.length > 60 ? `${line.slice(0, 58).trimEnd()}…` : line;
};

/** The opening page of a year: reached, going back in time, after the year's first day. */
export function YearTitle({
  year,
  facts: load,
  turned,
}: {
  year: number;
  facts: (year: number) => Promise<YearFacts>;
  /** Arrived at by a jump: the page turns up into place. */
  turned: boolean;
}) {
  const [facts, setFacts] = useState<YearFacts>();
  useEffect(() => {
    let wanted = true;
    void load(year).then((found) => {
      if (wanted) setFacts(found);
    });
    return () => {
      wanted = false;
    };
  }, [year, load]);

  return (
    <section className={`year-page${turned ? " turned" : ""}`} aria-label={`The year ${year}`}>
      <Numerals
        text={String(year)}
        seed={year}
        height={150}
        className="year-numerals"
        {...LOOK.numerals}
      />
      <p className="year-count">{facts ? `${count(facts.thoughts)} thoughts` : " "}</p>
      <div className="bookends">
        <blockquote>
          <span className="bookend-label">the first</span>
          <span className="bookend-text">{facts?.first ? firstWords(facts.first.body) : " "}</span>
        </blockquote>
        <blockquote>
          <span className="bookend-label">the last</span>
          <span className="bookend-text">{facts?.last ? firstWords(facts.last.body) : " "}</span>
        </blockquote>
      </div>
      <div className="year-places">
        {facts?.places.map((place, i) => (
          <StampMark
            key={place}
            text={place.toUpperCase()}
            seed={year * 7 + i}
            shape={i % 2 ? "ticket" : "rectangle"}
          />
        ))}
      </div>
      <span className="year-doodle">
        <Doodle
          name={["fern", "twig", "boat", "kite", "lighthouse", "mountains"][year % 6] as string}
          seed={year}
          tool={LOOK.tool}
          size={84}
        />
      </span>
    </section>
  );
}

"use client";

// The constellation as it is built, on the demo's invented thoughts, which no server has
// read: the worker sets them down by their tags. `?archive=large` is the two hundred
// thousand that its frame budget is measured on.
import { useEffect, useState } from "react";
import { Constellation } from "@/components/journal/constellation";
import { today } from "@/lib/demo/archive";

export function ConstellationSpecimen() {
  const [archive, setArchive] = useState<"demo" | "large">();
  useEffect(() => {
    setArchive(new URLSearchParams(location.search).get("archive") === "large" ? "large" : "demo");
  }, []);
  return (
    <>
      <h1 className="screen-title">Constellation</h1>
      {archive && <Constellation source={{ kind: "demo", archive, end: today() }} />}
    </>
  );
}

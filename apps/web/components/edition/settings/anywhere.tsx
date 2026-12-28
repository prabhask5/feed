"use client";

// The ways to write without opening Feed (spec 13). What they sign in with is made under API tokens.
import { useEffect, useState } from "react";
import { Row } from "../rows";
import type { PageProps } from "./pages";

export function Anywhere({ onPage }: PageProps) {
  const [{ origin, zone }, setHere] = useState({ origin: "", zone: "" });
  useEffect(
    () =>
      setHere({
        origin: location.origin,
        zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      }),
    [],
  );
  return (
    <>
      <p className="say">
        A Shortcut, a script or a button on the wall can print a thought without opening Feed. Each
        gets a token of its own.
      </p>
      <Row name="API tokens" about="Make one, or stop one" onPress={() => onPage("api-tokens")} />
      <h3>On an iPhone</h3>
      <p className="say">
        A Shortcut can ask for a thought, or hear one, and print it. Put it on the Action button, on
        the Lock Screen or on the back of the phone.
      </p>
      <ol className="how">
        <li>Make a token under API tokens, and copy it.</li>
        <li>
          In Shortcuts, add <b>Ask for Input</b>, then <b>Get Contents of URL</b>.
        </li>
        <li>
          The address is <code>{origin}/api/v1/thoughts</code>, the method is POST.
        </li>
        <li>
          Add the header <code>Authorization</code> with <code>Bearer</code> and your token.
        </li>
        <li>
          The body is JSON, with three text fields: <code>body</code>, the input you asked for;{" "}
          <code>tz</code>, <code>{zone}</code>; and <code>source</code>, <code>shortcut</code>.
        </li>
      </ol>
      <h3>From a link</h3>
      <p className="say">
        <code>{origin}/new?text=…</code> opens a page with those words already on it.
      </p>
    </>
  );
}

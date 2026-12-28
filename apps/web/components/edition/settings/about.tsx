"use client";

// What this is, and which version of it (spec 23).
import { useEffect, useState } from "react";
import type { Instance } from "@feed/shared/api";
import { call } from "@/lib/client/api";
import { VERSION } from "@/lib/version";

const SOURCE = "https://github.com/prabhask5/feed";

export function About() {
  const [server, setServer] = useState<string>();
  useEffect(() => {
    void call<Instance>("/instance").then((answer) => answer.ok && setServer(answer.data.version));
  }, []);
  return (
    <>
      <p className="say">A newspaper of your passing thoughts, on your own server.</p>
      <dl className="facts">
        <div>
          <dt>Version</dt>
          <dd>{VERSION}</dd>
        </div>
        {/* (An app that is open stays the one it was, when the server has a new one.) */}
        {server !== undefined && server !== VERSION && (
          <div>
            <dt>On your server</dt>
            <dd>{server}</dd>
          </div>
        )}
      </dl>
      <a className="row" href="/api/v1/openapi.json" target="_blank" rel="noreferrer">
        <span>
          The API
          <small>What a program can ask of Feed, described for programs</small>
        </span>
      </a>
      <a className="row" href={SOURCE} target="_blank" rel="noreferrer">
        <span>
          The source
          <small>{SOURCE.replace("https://", "")}, under the MIT licence</small>
        </span>
      </a>
      <p className="note">
        Place names are from <a href="https://www.geonames.org/">GeoNames</a>, CC BY 4.0.
      </p>
    </>
  );
}

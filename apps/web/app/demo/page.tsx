import type { Metadata } from "next";
import { DemoPages } from "./demo-pages";

export const metadata: Metadata = { title: "Feed — demo" };

export default function Demo() {
  return (
    <main>
      <h1>Feed</h1>
      <p className="quiet">
        A demo. Every thought below is invented, made in your browser, and gone when you leave.
      </p>
      <DemoPages />
    </main>
  );
}

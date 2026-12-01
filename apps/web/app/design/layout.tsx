import { type Metadata } from "next";
import { type ReactNode } from "react";
import { preload } from "react-dom";
import "@/components/paper/paper.css";
import "./faces.css";
import "./design.css";

export const metadata: Metadata = { title: "Feed — design" };

/** The three faces, fetched with the page rather than when first used. */
const FACES = [
  "fraunces-400-normal",
  "shadows-into-light-400-normal",
  "barlow-condensed-500-normal",
];

export default function Layout({ children }: { children: ReactNode }) {
  for (const face of FACES) {
    preload(`/fonts/${face}.woff2`, { as: "font", type: "font/woff2", crossOrigin: "anonymous" });
  }
  return children;
}

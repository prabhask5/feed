import { type ReactNode } from "react";
import { preload } from "react-dom";
import "@/components/paper/paper.css";
import "../faces.css";
import "../design.css";

/** The three faces of this direction, fetched with the page rather than when first used. */
const FACES = ["newsreader-400-normal", "caveat-500-normal", "courier-prime-400-normal"];

export default function Layout({ children }: { children: ReactNode }) {
  for (const face of FACES) {
    preload(`/fonts/${face}.woff2`, { as: "font", type: "font/woff2", crossOrigin: "anonymous" });
  }
  return children;
}

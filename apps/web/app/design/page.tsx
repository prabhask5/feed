import Link from "next/link";
import { preload } from "react-dom";
import { DIRECTIONS, SCREENS } from "@/components/design/directions";
import { Specimen } from "@/components/design/specimen";
import "@/components/paper/paper.css";
import "./faces.css";
import "./design.css";
import "./specimen.css";

/** The design milestone's front page: the three directions, then the toolkit specimen. */
export default function Design() {
  for (const face of ["kalam-400-normal", "courier-prime-400-normal"]) {
    preload(`/fonts/${face}.woff2`, { as: "font", type: "font/woff2", crossOrigin: "anonymous" });
  }
  return (
    <div className="design-index">
      <main>
        <h1>Feed — three directions</h1>
        <p>
          The same sketchbook, drawn three ways with one toolkit, on the same invented ten years.
          Open each on a phone and on a desk.
        </p>
        {Object.values(DIRECTIONS).map((direction) => (
          <section key={direction.id} aria-label={direction.name}>
            <h2>
              {direction.id.toUpperCase()} · {direction.name}
            </h2>
            <p>{direction.character}</p>
            <ul>
              {Object.entries(SCREENS).map(([screen, name]) => (
                <li key={screen}>
                  <Link href={`/design/${direction.id}/${screen}`}>{name}</Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
        <h2>The toolkit</h2>
        <p>
          Every primitive of the art toolkit, by day and by night. Each is drawn from a seed and
          never changes.
        </p>
      </main>
      <Specimen />
    </div>
  );
}

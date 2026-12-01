import Link from "next/link";
import { SCREENS } from "@/lib/look";
import { Specimen } from "@/components/design/specimen";
import "./specimen.css";

/** The design's front page: its screens on the demo archive, then the toolkit specimen. */
export default function Design() {
  return (
    <div className="design-index">
      <main className="plain stock stock-page">
        <h1>Feed — the design</h1>
        <p>
          An artist&rsquo;s sketchbook: heavy toothy paper, charcoal and graphite, loose watercolour
          washes. Each screen below runs on an invented ten years.
        </p>
        <ul>
          {Object.entries(SCREENS).map(([screen, name]) => (
            <li key={screen}>
              <Link href={`/design/${screen}`}>{name}</Link>
            </li>
          ))}
        </ul>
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

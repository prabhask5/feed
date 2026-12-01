import Link from "next/link";
import { Doodle } from "@/components/paper/ink";

/** The demo's composer tools: an invented place, the moment, and the way to a sketch. */
export function DemoTools() {
  return (
    <>
      <span className="chip">
        <Doodle name="map-pin" seed={3} tool="ink" size={18} />
        Ichijoji, Kyoto
      </span>
      <span className="chip">
        <Doodle name="hourglass" seed={4} tool="ink" size={18} />
        now
      </span>
      <Link className="chip" href="/design/sketch" aria-label="Sketch instead" prefetch={false}>
        <Doodle name="pencil" seed={5} tool="ink" size={18} />
        sketch
      </Link>
    </>
  );
}

import { memo } from "react";
import { hash, ornament, scene } from "@feed/paper";
import { Ink, once } from "@/components/paper/ink";

const partsOf = (id: string) =>
  once(`scene|${id}`, () =>
    scene(hash(id)).map((part) => ({ ...part, d: ornament(part.ornament, part.seed, "chalk") })),
  );

/** Draws a sketch ahead of its being shown. */
export const prepareSketch = (id: string): void => void partsOf(id);

/** The drawing of a thought. In the demo archive it is composed by the toolkit from its id. */
export const SketchArt = memo(function SketchArt({ id }: { id: string }) {
  return (
    <Ink box={[300, 200]} size={264} weight={2.2} label="A sketch" className="sketch-art">
      {partsOf(id).map((part) => (
        <path
          key={part.seed}
          d={part.d}
          transform={`translate(${part.x} ${part.y}) scale(${part.size / 100})`}
          style={{ color: `var(--sketch-${part.ink})` }}
        />
      ))}
    </Ink>
  );
});

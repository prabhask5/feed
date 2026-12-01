import { memo } from "react";
import { hash, ornament, scene } from "@feed/paper";
import { Ink, once } from "@/components/paper/ink";

/** The drawing of a thought. In the demo archive it is composed by the toolkit from its id. */
export const SketchArt = memo(function SketchArt({ id }: { id: string }) {
  const parts = once(`scene|${id}`, () => scene(hash(id)));
  return (
    <Ink box={[300, 200]} size={264} weight={2.2} label="A sketch" className="sketch-art">
      {parts.map((part) => (
        <path
          key={part.seed}
          d={once(`part|${part.ornament}|${part.seed}`, () =>
            ornament(part.ornament, part.seed, "chalk"),
          )}
          transform={`translate(${part.x} ${part.y}) scale(${part.size / 100})`}
          style={{ color: `var(--sketch-${part.ink})` }}
        />
      ))}
    </Ink>
  );
});

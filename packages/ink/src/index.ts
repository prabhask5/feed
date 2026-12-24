// Drawings, which thoughts had before The Edition and keep: strokes, how they are written down, and
// their outlines.
export {
  INKS,
  quantize,
  quantizeSize,
  SHEET,
  TOOLS,
  type Aspect,
  type Point,
  type Sketch,
  type Stroke,
  type Tool,
} from "./model.ts";
export { BadSketch, decodeSketch, encodeSketch, UnknownSketchVersion, VERSION } from "./encode.ts";
export {
  drawing,
  outlinePath,
  strokeOutline,
  strokePath,
  TOOL_LOOK,
  type Drawing,
} from "./outline.ts";

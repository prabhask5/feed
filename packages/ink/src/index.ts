// The drawing engine for sketches: the stroke model, its encoding, and its outlines.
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
export { InputFilter, pressureOf, tiltOf, type PointerKind } from "./input.ts";
export { History } from "./history.ts";
export { eraseArea, eraseStrokes } from "./erase.ts";
export { replay, REPLAY_CAP_MS, type Replay } from "./replay.ts";

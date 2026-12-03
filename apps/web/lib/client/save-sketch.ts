// A sketch saved as a picture (spec 09): the same SVG the export writes, or that SVG drawn
// into a PNG three times the size of its sheet. Made on the device; nothing is sent anywhere.
// Fetched when the owner asks, so that it is on no page's way to the cursor.
import { sketchSvg } from "@feed/shared/archive/export";
import { drawingOf } from "./sketches";

/** How many pixels of the PNG to one unit of the sheet. */
const PNG_SCALE = 3;

export async function sketchFile(id: string, format: "svg" | "png"): Promise<Blob | null> {
  const drawing = await drawingOf(id);
  if (!drawing) return null;
  const svg = new Blob([sketchSvg(drawing)], { type: "image/svg+xml" });
  if (format === "svg") return svg;
  const url = URL.createObjectURL(svg);
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("The drawing could not be made into a picture."));
      image.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(drawing.width * PNG_SCALE);
    canvas.height = Math.round(drawing.height * PNG_SCALE);
    canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Hands a file to the browser to be saved. */
export function save(file: Blob, name: string): void {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

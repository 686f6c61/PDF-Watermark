export type Point = { x: number; y: number };
export type Box = { left: number; top: number; width: number; height: number };

export function normalizeHex(value: string): string | null {
  const match = /^#?([\da-f]{3}|[\da-f]{6})$/i.exec(value.trim());
  const digits = match?.[1];
  if (!digits) return null;
  return "#" + (digits.length === 3 ? [...digits].map((c) => c + c).join("") : digits).toUpperCase();
}

export function containBox(box: Box, width: number, height: number): Box | null {
  if (!width || !height || !box.width || !box.height) return null;
  const scale = Math.min(box.width / width, box.height / height);
  const fittedWidth = width * scale;
  const fittedHeight = height * scale;
  return {
    left: box.left + (box.width - fittedWidth) / 2,
    top: box.top + (box.height - fittedHeight) / 2,
    width: fittedWidth,
    height: fittedHeight,
  };
}

// Centers of edge pixels remain pickable; padding outside the document never is.
export function pointInBox(box: Box, x: number, y: number): Point | null {
  const point = { x: (x - box.left) / box.width, y: (y - box.top) / box.height };
  return point.x >= 0 && point.x < 1 && point.y >= 0 && point.y < 1 ? point : null;
}

export function bitmapPixel(point: Point, width: number, height: number): Point {
  return {
    x: Math.min(width - 1, Math.max(0, Math.floor(point.x * width))),
    y: Math.min(height - 1, Math.max(0, Math.floor(point.y * height))),
  };
}

// Match the white document surface. Fully transparent pixels have no color.
export function rgbaOnWhite(r: number, g: number, b: number, alpha: number): string | null {
  if (alpha === 0) return null;
  return "#" + [r, g, b].map((c) => Math.round((c * alpha + 255 * (255 - alpha)) / 255)
    .toString(16).padStart(2, "0")).join("").toUpperCase();
}

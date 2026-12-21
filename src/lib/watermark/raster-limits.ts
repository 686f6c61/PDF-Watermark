/** Bounds canvas allocations, independent of the compressed upload byte limit. */
export const MAX_OUTPUT_EDGE = 16_384;
export const MAX_OUTPUT_PIXELS = 64_000_000;
const MAX_PREVIEW_EDGE = 1_600;
const MAX_PREVIEW_PIXELS = 2_000_000;

export function canAllocateOutputRaster(width: number, height: number): boolean {
  return Number.isSafeInteger(width) && Number.isSafeInteger(height)
    && width > 0 && height > 0
    && width <= MAX_OUTPUT_EDGE && height <= MAX_OUTPUT_EDGE
    && width * height <= MAX_OUTPUT_PIXELS;
}

/** Preserve proportions and cap both dimensions before allocating a preview. */
export function fitPreviewScale(width: number, height: number, preferred: number): number {
  if (
    !Number.isFinite(width) || !Number.isFinite(height) || !Number.isFinite(preferred)
    || width <= 0 || height <= 0 || preferred <= 0
  ) return 0;
  return Math.min(
    preferred,
    MAX_PREVIEW_EDGE / width,
    MAX_PREVIEW_EDGE / height,
    // Divide in steps rather than multiplying arbitrarily large dimensions.
    Math.sqrt(MAX_PREVIEW_PIXELS / width / height),
  );
}

import { describe, expect, it } from "vitest";
import { canAllocateOutputRaster, fitPreviewScale } from "../../src/lib/watermark/raster-limits";

describe("output raster allocation", () => {
  it("preserves normal photos and enforces the exact pixel budget", () => {
    expect(canAllocateOutputRaster(8064, 6048)).toBe(true);
    expect(canAllocateOutputRaster(8000, 8000)).toBe(true);
    expect(canAllocateOutputRaster(8000, 8001)).toBe(false);
  });
  it("rejects pathological sides and invalid dimensions", () => {
    expect(canAllocateOutputRaster(16_384, 1)).toBe(true);
    for (const width of [16_385, 0, -1, 0.1, NaN, Infinity]) {
      expect(canAllocateOutputRaster(width, 10)).toBe(false);
    }
  });
});

describe("preview raster allocation", () => {
  it("retains normal resolution and scales tall files rather than only limiting width", () => {
    expect(fitPreviewScale(595, 842, 1.4)).toBe(1.4);
    expect(fitPreviewScale(400, 8000, 1)).toBe(0.2);
  });
  it("applies the area budget to square pages and rejects invalid geometry", () => {
    const scale = fitPreviewScale(50_000, 50_000, 1.4);
    expect((50_000 * scale) ** 2).toBeCloseTo(2_000_000, 3);
    expect(fitPreviewScale(10, Infinity, 1)).toBe(0);
  });
});

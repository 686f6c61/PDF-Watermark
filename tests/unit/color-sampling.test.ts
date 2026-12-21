import { describe, expect, it } from "vitest";
import { bitmapPixel, containBox, normalizeHex, pointInBox, rgbaOnWhite } from "../../src/lib/ui/color-sampling";

describe("document color sampling", () => {
  it("maps CSS coordinates to downscaled and letterboxed backing pixels", () => {
    const fit = containBox({ left: 100, top: 50, width: 400, height: 300 }, 1600, 800)!;
    expect(fit).toEqual({ left: 100, top: 100, width: 400, height: 200 });
    expect(pointInBox(fit, 200, 99)).toBeNull();
    expect(pointInBox(fit, 500, 300)).toBeNull();
    expect(bitmapPixel(pointInBox(fit, 400, 200)!, 1600, 800)).toEqual({ x: 1200, y: 400 });
    expect(bitmapPixel({ x: 1, y: 1 }, 1600, 800)).toEqual({ x: 1599, y: 799 });
  });
  it("resolves opaque and semi-transparent colors on white, not fully transparent pixels", () => {
    expect(rgbaOnWhite(0, 102, 204, 255)).toBe("#0066CC");
    expect(rgbaOnWhite(255, 0, 0, 128)).toBe("#FF7F7F");
    expect(rgbaOnWhite(0, 0, 0, 0)).toBeNull();
  });
  it("expands shorthand, normalizes casing and rejects non-HEX input", () => {
    expect(normalizeHex(" AbC ")).toBe("#AABBCC");
    expect(normalizeHex("#0066cc")).toBe("#0066CC");
    for (const invalid of ["red", "#12", "rgb(0,0,0)", "#12345678", "##abc", "#a b c"]) {
      expect(normalizeHex(invalid)).toBeNull();
    }
  });
});

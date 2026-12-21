import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { decodePDFRawStream, PDFArray, PDFDocument, PDFRawStream, rgb } from "pdf-lib";

async function openSpanish(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("pdf-watermark-consent", "rejected");
    localStorage.setItem("pdf-watermark-lang-pref", "es");
    Object.defineProperty(window, "EyeDropper", { configurable: true, value: undefined });
  });
  await page.goto("/");
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
}

const sampler = (page: Page) => page.getByRole("button", { name: "Tomar color del original" });
const sampleTarget = (page: Page) => page.getByRole("button", { name: "Cuentagotas del documento original" });

test("cuentagotas táctil offline, transparencia, HEX y descarga PNG", async ({ browser, baseURL }) => {
  const touch = await browser.newContext({
    baseURL, hasTouch: true, deviceScaleFactor: 2, viewport: { width: 420, height: 850 },
  });
  try {
    const page = await touch.newPage();
    await openSpanish(page);
    const bytes = await page.evaluate(async () => {
      const canvas = document.createElement("canvas");
      canvas.width = 300; canvas.height = 120;
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "white";
      ctx.fillRect(60, 0, 240, 120);
      ctx.fillStyle = "#0066CC";
      ctx.fillRect(60, 0, 60, 120);
      return [...new Uint8Array(await (await new Promise<Blob>((resolve) =>
        canvas.toBlob((blob) => resolve(blob!)),
      )).arrayBuffer())];
    });
    await touch.setOffline(true);
    await page.reload();
    await expect.poll(() => page.locator("astro-island[ssr]").count()).toBe(0);
    await page.locator('input[type="file"]').first().setInputFiles({
      name: "palette.png", mimeType: "image/png", buffer: Buffer.from(bytes),
    });
    await expect(sampler(page)).toBeEnabled();
    await sampler(page).tap();
    const target = sampleTarget(page);
    await target.scrollIntoViewIfNeeded();
    const box = (await target.boundingBox())!;
    await target.tap({ position: { x: box.width * 0.1, y: box.height / 2 } });
    await expect(page.getByText("El píxel es transparente.", { exact: false })).toBeVisible();
    await target.tap({ position: { x: box.width * 0.3, y: box.height / 2 } });
    const hex = page.getByLabel("Color HEX");
    await expect(hex).toHaveValue("#0066CC");
    await hex.fill("rojo");
    await hex.press("Enter");
    await expect(hex).toHaveAttribute("aria-invalid", "true");
    await hex.press("Escape");
    await expect(hex).toHaveValue("#0066CC");
    await hex.fill("f60");
    await hex.press("Enter");
    await expect(hex).toHaveValue("#FF6600");
    await page.getByLabel("Texto de la marca de agua").fill("COLOR");
    await page.getByRole("button", { name: "Centrado", exact: true }).click();
    await page.locator("#wm-opacity").fill("1");
    await page.getByRole("button", { name: "Reset 0°", exact: true }).click();
    const downloading = page.waitForEvent("download");
    await page.getByRole("button", { name: /aplicar y descargar/i }).click();
    const bytesOut = await readFile((await (await downloading).path())!);
    const { width, height, orange } = await page.evaluate(async (data) => {
      const bitmap = await createImageBitmap(new Blob([new Uint8Array(data)], { type: "image/png" }));
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width; canvas.height = bitmap.height;
      const context = canvas.getContext("2d")!;
      context.drawImage(bitmap, 0, 0);
      const pixels = context.getImageData(120, 0, bitmap.width - 120, bitmap.height).data;
      let orange = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i]! > 249 && pixels[i + 1]! - pixels[i + 2]! > 9) orange++;
      }
      return { width: bitmap.width, height: bitmap.height, orange };
    }, [...bytesOut]);
    expect({ width, height }).toEqual({ width: 300, height: 120 });
    expect(orange).toBeGreaterThan(0);
  } finally {
    await touch.close();
  }
});

test("muestrea el PDF con teclado y no aplica una página anterior", async ({ page }) => {
  const doc = await PDFDocument.create();
  doc.addPage([1700, 816]).drawRectangle({ x: 0, y: 0, width: 1700, height: 816, color: rgb(1, 0, 0) });
  doc.addPage([500, 240]).drawRectangle({ x: 0, y: 0, width: 500, height: 240, color: rgb(0, 0, 1) });
  await openSpanish(page);
  await page.locator('input[type="file"]').first().setInputFiles({
    name: "pages.pdf", mimeType: "application/pdf", buffer: Buffer.from(await doc.save()),
  });
  await sampler(page).click();
  await expect(sampleTarget(page)).toBeFocused();
  expect(await page.locator(".original canvas").evaluate((canvas: HTMLCanvasElement) => canvas.width)).toBe(1600);
  const targetSize = (await sampleTarget(page).boundingBox())!;
  await sampleTarget(page).click({ position: { x: targetSize.width / 2, y: 2 } });
  await expect(page.getByText("Ese punto está fuera del documento.", { exact: false })).toBeVisible();
  await sampleTarget(page).press("Escape");
  await expect(sampler(page)).toBeFocused();
  await sampler(page).click();
  await page.getByRole("button", { name: "Siguiente", exact: true }).click();
  await expect(sampleTarget(page)).toHaveCount(0);
  await sampler(page).click();
  await sampleTarget(page).press("ArrowLeft");
  await sampleTarget(page).press("Enter");
  await expect(page.getByLabel("Color HEX")).toHaveValue("#0000FF");
  await page.getByLabel("Texto de la marca de agua").fill("COLOR");
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: /aplicar y descargar/i }).click();
  const bytes = await readFile((await (await downloading).path())!);
  const output = await PDFDocument.load(bytes);
  const contents = output.getPage(0).node.Contents();
  if (!(contents instanceof PDFArray)) throw new Error("Missing PDF content streams");
  const operators = [...Array(contents.size()).keys()].map((i) => {
    const stream = contents.lookup(i, PDFRawStream);
    return Buffer.from(decodePDFRawStream(stream).decode()).toString("ascii");
  }).join("\n");
  expect(operators).toMatch(/\b1 0 0 rg\b/); // original first page
  expect(operators).toMatch(/\b0 0 1 rg\b/); // sampled second-page blue, on first-page output
});
